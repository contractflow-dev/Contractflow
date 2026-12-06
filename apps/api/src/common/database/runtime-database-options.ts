import { TYPEORM_EXECUTION_SAFETY } from './typeorm-execution-options';

export interface RuntimeDatabaseSettings {
  nodeEnv: string;
  databaseUrl: string;
  ssl?: boolean;
  /** PEM certificate(s) of the CA that signed the server's certificate. */
  sslCa?: string;
  /** Encrypt without checking the server's certificate. Avoid. */
  sslAllowUnverified?: boolean;
}

export type DatabaseSslOptions =
  | false
  | { rejectUnauthorized: true; ca?: string }
  | { rejectUnauthorized: false };

export function resolveDatabaseSsl(
  nodeEnv: string | undefined,
  ssl: boolean | undefined,
): boolean {
  return ssl ?? nodeEnv === 'production';
}

/**
 * TLS for the database connection. The server's certificate is checked
 * against Node's trusted CAs, or `ca` when the provider uses its own CA, so
 * nobody between the API and the database can pose as the database. Skipping
 * the check takes an explicit `allowUnverified`.
 */
export function databaseSslOptions(
  useSsl: boolean,
  ca?: string,
  allowUnverified = false,
): DatabaseSslOptions {
  if (!useSsl) return false;
  if (allowUnverified) return { rejectUnauthorized: false };
  // Hosting dashboards often store a PEM on one line with literal "\n".
  const pem = ca?.replace(/\\n/g, '\n').trim();
  return pem
    ? { rejectUnauthorized: true, ca: pem }
    : { rejectUnauthorized: true };
}

export function createRuntimeDatabaseOptions({
  nodeEnv,
  databaseUrl,
  ssl,
  sslCa,
  sslAllowUnverified,
}: RuntimeDatabaseSettings) {
  const tls = databaseSslOptions(
    resolveDatabaseSsl(nodeEnv, ssl),
    sslCa,
    sslAllowUnverified,
  );

  return {
    type: 'postgres' as const,
    url: databaseUrl,
    autoLoadEntities: true,
    ...TYPEORM_EXECUTION_SAFETY,
    ssl: tls,
    extra: tls ? { ssl: tls } : {},
  };
}
