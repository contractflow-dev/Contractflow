import { config } from 'dotenv';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { registeredMigrations } from './registered-migrations';
import {
  databaseSslOptions,
  resolveDatabaseSsl,
} from './runtime-database-options';
import { TYPEORM_EXECUTION_SAFETY } from './typeorm-execution-options';

config({ path: ['.env', '../../.env'] });

const rawDbSsl = process.env.DB_SSL?.trim();
const tls = databaseSslOptions(
  resolveDatabaseSsl(
    process.env.NODE_ENV,
    rawDbSsl ? rawDbSsl === 'true' : undefined,
  ),
  process.env.DB_SSL_CA,
  process.env.DB_SSL_ALLOW_UNVERIFIED?.trim() === 'true',
);

export function createMigrationDataSource(
  databaseUrl: string | undefined,
  entities: DataSourceOptions['entities'] = [
    __dirname + '/../../modules/**/*.entity{.ts,.js}',
  ],
): DataSource {
  return new DataSource({
    type: 'postgres',
    url: databaseUrl,
    entities,
    migrations: registeredMigrations,
    ssl: tls,
    extra: tls ? { ssl: tls } : {},
    ...TYPEORM_EXECUTION_SAFETY,
  });
}

export default createMigrationDataSource(process.env.DATABASE_URL);
