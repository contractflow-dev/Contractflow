import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { IdentityModule } from './modules/identity/identity.module';
import { ContractModule } from './modules/contract/contract-module';
import { ContractGroupModule } from './modules/contract-group/contract-group.module';
import { CrossCuttingModule } from './modules/cross-cutting/cross-cutting.module';
import { AdminModule } from './modules/admin/admin.module';
import { ComplianceModule } from './modules/compliance/compliance-module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { FinancialModule } from './modules/financial/financial.module';
import { HseModule } from './modules/hse/hse.module';
import { SiteOperationsModule } from './modules/site-operations/site-operations.module';
import { validateEnv } from './config/env.validation';
import { HealthController } from './health.controller';
import { createRuntimeDatabaseOptions } from './common/database/runtime-database-options';
import { RATE_LIMITS } from './common/throttling/rate-limits';
import { DatabaseErrorFilter } from './common/filters/database-error.filter';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env'],
      validate: validateEnv,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const options = createRuntimeDatabaseOptions({
          nodeEnv: config.get<string>('NODE_ENV') ?? 'development',
          databaseUrl: config.getOrThrow<string>('DATABASE_URL'),
          ssl: config.get<boolean>('DB_SSL'),
          sslCa: config.get<string>('DB_SSL_CA'),
          sslAllowUnverified: config.get<boolean>('DB_SSL_ALLOW_UNVERIFIED'),
        });
        if (options.ssl && !options.ssl.rejectUnauthorized) {
          new Logger('Database').warn(
            "DB_SSL_ALLOW_UNVERIFIED is on: the database's certificate is not checked.",
          );
        }
        return options;
      },
    }),
    ThrottlerModule.forRoot(RATE_LIMITS),
    IdentityModule,
    ContractModule,
    ContractGroupModule,
    CrossCuttingModule,
    AdminModule,
    ComplianceModule,
    DeliveryModule,
    FinancialModule,
    HseModule,
    SiteOperationsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: DatabaseErrorFilter }],
})
export class AppModule {}