import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api', {
    exclude: ['health'],
  });
  const config = app.get(ConfigService);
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
  // Containers (Docker, ECS) stop tasks with SIGTERM. Without these hooks the
  // Node process ignores it as PID 1 and is killed after the stop timeout;
  // with them Nest stops accepting connections, closes the database pool and
  // the S3 client (OnModuleDestroy), then exits.
  app.enableShutdownHooks();

  const port = process.env.PORT ?? 3001;
  await app.listen(port, '0.0.0.0');
  console.log(`API running on 0.0.0.0:${port}`);
}
void bootstrap();
