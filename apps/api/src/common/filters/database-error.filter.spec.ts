import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  type INestApplication,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { QueryFailedError } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseErrorFilter } from './database-error.filter';

const failures: Record<string, Record<string, string>> = {
  duplicate: {
    code: '23505',
    constraint: 'uq_hse_inspection_reference',
    detail:
      'Key (contract_id, reference_number)=(01J…, INS-001) already exists.',
  },
  'in-use': {
    code: '23503',
    constraint: 'fk_hse_corrective_action_finding',
    detail:
      'Key (id)=(01J…) is still referenced from table "hse_corrective_action".',
  },
  missing: {
    code: '23503',
    constraint: 'FK_site',
    detail:
      'Key (contract_site_id)=(01J…) is not present in table "contract_site".',
  },
  settled: { code: 'P0001' },
  'same-time': { code: '40P01' },
  invalid: { code: '23514', constraint: 'ck_payment_sequence' },
  unknown: { code: '53300' },
};

@Controller('fail')
class FailingController {
  @Get('forbidden')
  forbidden() {
    throw new ForbiddenException('Not yours.');
  }

  @Get(':kind')
  fail(@Param('kind') kind: string) {
    throw new QueryFailedError(
      'INSERT INTO secret_table VALUES ($1)',
      ['secret-value'],
      Object.assign(new Error('db said no'), failures[kind]),
    );
  }
}

describe('DatabaseErrorFilter', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [FailingController],
      providers: [{ provide: APP_FILTER, useClass: DatabaseErrorFilter }],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(() => app.close());

  const get = (path: string) => request(app.getHttpServer()).get(path);

  it.each([
    ['duplicate', 409, 'This conflicts with an existing record'],
    ['in-use', 409, 'still in use elsewhere'],
    ['missing', 400, 'doesn’t exist or was removed'],
    ['settled', 409, 'can no longer be edited'],
    ['same-time', 409, 'changed this at the same time'],
    ['invalid', 400, 'values aren’t valid'],
  ])('answers %s with %i', async (kind, status, message) => {
    const response = await get(`/fail/${kind}`).expect(status);
    expect(response.body.statusCode).toBe(status);
    expect(response.body.message).toContain(message);
  });

  it('never shows constraint names, tables, SQL or values', async () => {
    for (const kind of Object.keys(failures)) {
      const body = JSON.stringify((await get(`/fail/${kind}`)).body);
      for (const secret of [
        'uq_',
        'fk_',
        'FK_',
        'ck_',
        'secret',
        'Key (',
        'db said no',
      ]) {
        expect(body).not.toContain(secret);
      }
    }
  });

  it('leaves unrecognised database failures as a 500', async () => {
    await get('/fail/unknown').expect(500, {
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('leaves the application’s own HTTP errors alone', async () => {
    await get('/fail/forbidden').expect(403, {
      statusCode: 403,
      message: 'Not yours.',
      error: 'Forbidden',
    });
  });
});
