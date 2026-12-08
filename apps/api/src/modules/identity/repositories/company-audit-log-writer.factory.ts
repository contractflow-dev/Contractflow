import type { EntityManager, Repository } from 'typeorm';
import type { ITransactionContextFactory } from '../../../common/database/transaction-context.factory.interface';
import { CompanyAuditLog } from '../entities/company-audit-log.entity';
import type {
  ICompanyAuditEntry,
  ICompanyAuditLogWriter,
} from '../interface/company-admin-persistence.interface';

/**
 * Injection token for `CompanyAuditLogWriterFactory`, which the identity
 * module exports. Another module's transaction-context factory uses it to
 * record company audit entries in the same transaction as the change they
 * describe, without reaching into identity's repositories: identity still
 * owns the table and how it is written.
 */
export const COMPANY_AUDIT_LOG_WRITER_FACTORY = Symbol(
  'COMPANY_AUDIT_LOG_WRITER_FACTORY',
);

export type ICompanyAuditLogWriterFactory =
  ITransactionContextFactory<ICompanyAuditLogWriter>;

/** Appends to `company_audit_log`; it never updates or deletes. */
export class CompanyAuditLogWriter implements ICompanyAuditLogWriter {
  constructor(private readonly repository: Repository<CompanyAuditLog>) {}

  async append(entry: ICompanyAuditEntry): Promise<void> {
    // save, not insert: it runs the entity's @BeforeInsert ULID generation.
    await this.repository.save(this.repository.create(entry));
  }
}

/** A company audit writer on the given transaction. */
export class CompanyAuditLogWriterFactory implements ICompanyAuditLogWriterFactory {
  create(manager: EntityManager): ICompanyAuditLogWriter {
    return new CompanyAuditLogWriter(manager.getRepository(CompanyAuditLog));
  }
}
