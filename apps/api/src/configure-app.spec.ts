import {
  Controller,
  Get,
  Injectable,
  Res,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Response } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { configureApp } from './configure-app';

const events: string[] = [];
let finishSlowRequest: () => void = () => undefined;

@Controller('slow')
class SlowController {
  @Get()
  async slow(@Res({ passthrough: true }) res: Response) {
    events.push('request started');
    res.on('finish', () => events.push('response sent'));
    await new Promise<void>((resolve) => (finishSlowRequest = resolve));
    return { done: true };
  }
}

/** Stands in for the storage and database clients. */
@Injectable()
class ConnectionPool implements OnApplicationShutdown {
  onApplicationShutdown() {
    events.push('connections closed');
  }
}

const config = {
  get: () => undefined,
  getOrThrow: () => 'http://localhost:3000',
} as unknown as ConfigService;

async function startApp() {
  const moduleRef = await Test.createTestingModule({
    controllers: [SlowController],
    providers: [ConnectionPool],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
  });
  configureApp(app, config);
  await app.listen(0, '127.0.0.1');
  return app;
}

describe('configureApp shutdown', () => {
  it('listens for SIGTERM and stops listening once closed', async () => {
    const before = process.listenerCount('SIGTERM');
    const app = await startApp();
    expect(process.listenerCount('SIGTERM')).toBe(before + 1);
    await app.close();
    expect(process.listenerCount('SIGTERM')).toBe(before);
  });

  it('lets a request in flight finish before closing connections', async () => {
    events.length = 0;
    const app = await startApp();
    // `.then` sends it now; supertest is lazy until awaited.
    const response = request(app.getHttpServer())
      .get('/api/slow')
      .then((res) => res);
    await expect.poll(() => events).toContain('request started');

    // The SIGTERM handler runs the same shutdown sequence.
    const closing = app.close();
    setTimeout(() => finishSlowRequest(), 50);

    expect((await response).body).toEqual({ done: true });
    await closing;
    expect(events).toEqual([
      'request started',
      'response sent',
      'connections closed',
    ]);
  });
});
