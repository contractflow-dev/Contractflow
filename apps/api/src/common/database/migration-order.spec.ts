import { DataSource, MigrationExecutor } from 'typeorm';
import { readFileSync } from 'node:fs';
import migrationDataSource from './data-source';
import { registeredMigrations } from './registered-migrations';
import { TYPEORM_EXECUTION_SAFETY } from './typeorm-execution-options';
import {
  createRuntimeDatabaseOptions,
  databaseSslOptions,
} from './runtime-database-options';

class TestableMigrationExecutor extends MigrationExecutor {
  orderedMigrationNames(): string[] {
    return this.getMigrations().map(({ name }) => name);
  }
}

describe('database migration configuration', () => {
  it('orders identity and domain bootstraps before dependent migrations', () => {
    const dataSource = new DataSource({ type: 'postgres' });
    // A DataSource holds migration instances; TypeORM orders them by the
    // timestamp at the end of each class name.
    dataSource.migrations.push(
      ...registeredMigrations.map((Migration) => new Migration()),
    );

    expect(
      new TestableMigrationExecutor(dataSource).orderedMigrationNames(),
    ).toEqual([
      'IdentitySchemaBootstrap1749000000000',
      'AuthCompanyMembership1760000000000',
      'CompanyAdminWorkflows1761000000000',
      'CreateDomainSchema1791882600000',
      'ContractRoleRevocationNullable1791882600001',
      'NullableActivityRequestContext1791882600002',
      'WorkspaceAdminRole1791882600003',
      'ContractRoleInvitations1791882600004',
      'ContractLifecycle1792862700000',
      'CompanyInvitationExpiryIndex1792862700001',
      'CompanyInvitationOptionalNames1793100000000',
      'CompanyEmailVerification1793200000000',
      'DocumentObjectStorage1793300000000',
      'PasswordResetToken1793400000000',
      'CompanyLevelDocuments1793500000000',
      'CompanyRoleAssignmentIndex1793500000001',
      'CompanyMembershipRoles1793600000000',
      'ActivityLogAuditFields1793700000000',
      'MilestoneWorkflow1793800000000',
      'ContractPartyClassification1793900000000',
      'UlidEntityReferences1794000000000',
      'ContractStatusHistoryValues1794000000001',
      'SubcontractParentRules1794000000002',
      'ContractPartyRules1794000000003',
      'RemoveActualCompletionDate1794000000004',
      'ContractLifecycleTemplates1794100000000',
      'ContractVariationWorkflow1794200000000',
      'SiteDailyLogWorkflow1794300000000',
      'InvoiceWorkflow1794400000000',
      'PaymentWorkflow1794500000000',
      'HseIncidentWorkflow1794600000000',
      'HseInspectionWorkflow1794700000000',
      'ScopeAndJoinIndexes1794800000000',
      'ContractGroups1794900000000',
      'SubcontractsToGroups1795000000000',
      'NotificationsInbox1795100000000',
      'CompanyAuditLogImmutable1795200000000',
      'DropParentContract1795300000000',
    ]);
  });

  it('keeps the CLI data source independent from schema synchronization', () => {
    expect(migrationDataSource.options.synchronize).toBe(false);
    expect(migrationDataSource.options.migrationsRun).toBe(false);
    expect(TYPEORM_EXECUTION_SAFETY).toEqual({
      synchronize: false,
      migrationsRun: false,
    });
  });

  it('uses the runtime database-options helper in the Nest configuration', () => {
    const runtimeConfiguration = readFileSync(
      new URL('../../app.module.ts', import.meta.url),
      'utf8',
    );
    expect(runtimeConfiguration).toContain('createRuntimeDatabaseOptions');
    expect(runtimeConfiguration).not.toContain('DB_SYNC');
  });

  it('disables schema synchronization in production even when DB_SYNC is true', () => {
    const options = createRuntimeDatabaseOptions({
      nodeEnv: 'production',
      databaseUrl: 'postgres://localhost/contractflow',
    });

    expect(options.synchronize).toBe(false);
    expect(options.migrationsRun).toBe(false);
  });

  it.each([
    ['production', undefined, true],
    ['development', undefined, false],
    ['production', false, false],
    ['development', true, true],
  ] as const)(
    'resolves SSL for NODE_ENV=%s with DB_SSL=%s to %s',
    (nodeEnv, ssl, expected) => {
      const options = createRuntimeDatabaseOptions({
        nodeEnv,
        databaseUrl: 'postgres://localhost/contractflow',
        ssl,
      });

      expect(options.ssl).toEqual(
        expected ? { rejectUnauthorized: true } : false,
      );
    },
  );

  it('checks the certificate against a given CA, written on one line or several', () => {
    const pem = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
    for (const written of [pem, pem.replace(/\n/g, '\\n')]) {
      const options = createRuntimeDatabaseOptions({
        nodeEnv: 'production',
        databaseUrl: 'postgres://localhost/contractflow',
        sslCa: written,
      });

      expect(options.ssl).toEqual({ rejectUnauthorized: true, ca: pem });
      expect(options.extra).toEqual({ ssl: options.ssl });
    }
  });

  it('keeps extra.ssl in step with ssl', () => {
    const options = createRuntimeDatabaseOptions({
      nodeEnv: 'production',
      databaseUrl: 'postgres://localhost/contractflow',
    });
    expect(options.extra).toEqual({ ssl: options.ssl });
  });

  it('skips the certificate check only when explicitly allowed', () => {
    const options = createRuntimeDatabaseOptions({
      nodeEnv: 'production',
      databaseUrl: 'postgres://localhost/contractflow',
      sslAllowUnverified: true,
    });

    expect(options.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('never checks or skips a certificate without TLS', () => {
    expect(databaseSslOptions(false, 'pem', true)).toBe(false);
  });

  it.each(['development', 'test'])(
    'keeps schema synchronization disabled in %s',
    (nodeEnv) => {
      const options = createRuntimeDatabaseOptions({
        nodeEnv,
        databaseUrl: 'postgres://localhost/contractflow',
      });

      expect(options.synchronize).toBe(false);
      expect(options.migrationsRun).toBe(false);
    },
  );
});
