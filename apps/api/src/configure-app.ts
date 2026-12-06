import { ValidationPipe } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';

/** Everything the API sets up on the app before it starts listening. */
export function configureApp(
  app: NestExpressApplication,
  config: ConfigService,
): void {
  app.setGlobalPrefix('api', {
    exclude: ['health'],
  });
  // Client addresses for rate limits and sessions, behind the host's proxy.
  app.set('trust proxy', config.get<number>('TRUST_PROXY_HOPS') ?? 0);
  app.enableCors({
    origin: new URL(
      config.get<string>('CORS_ORIGIN') ?? config.getOrThrow<string>('WEB_URL'),
    ).origin,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Company-Id',
      'X-Contract-Id',
    ],
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // On SIGTERM (a deploy or restart) stop taking requests, let the ones in
  // flight finish, then close storage and database connections, instead of
  // dropping them mid-request.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
}
