import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  type DeepPartial,
  type ObjectLiteral,
  type Repository,
} from 'typeorm';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import { DocumentVersion } from '../../cross-cutting/entities/document-version.entity';
import { Document } from '../../cross-cutting/entities/document.entity';
import {
  InvoiceAdjustment,
  InvoiceAttachment,
  InvoiceLineItem,
} from '../entities/invoice-parts.entity';

type Scope = IContractScope;
type Part = ObjectLiteral & {
  id: string;
  contractId: string;
  invoiceId: string;
};

/** An invoice's parts, replaced as a whole while it is a draft. */
abstract class InvoicePartRepository<
  Entity extends Part,
> extends ContractScopedRepository<Entity> {
  async replace(
    scope: Scope,
    invoiceId: string,
    rows: Array<DeepPartial<Entity>>,
  ): Promise<void> {
    await this.repository.delete({
      contractId: scope.contractId,
      invoiceId,
    } as never);
    await this.saveMany(
      scope,
      this.createMany(
        scope,
        rows.map((row) => ({ ...row, invoiceId }) as DeepPartial<Entity>),
      ),
    );
  }

  listForInvoice(scope: Scope, invoiceId: string) {
    return this.findAll(scope, {
      where: { invoiceId } as never,
      order: { createdAt: 'ASC', id: 'ASC' } as never,
    });
  }

  listForInvoices(scope: Scope, invoiceIds: string[]) {
    if (!invoiceIds.length) return Promise.resolve([] as Entity[]);
    return this.findAll(scope, {
      where: { invoiceId: In(invoiceIds) } as never,
    });
  }
}

@Injectable()
export class InvoiceLineItemRepository extends InvoicePartRepository<InvoiceLineItem> {
  constructor(
    @InjectRepository(InvoiceLineItem) repository: Repository<InvoiceLineItem>,
  ) {
    super(repository);
  }
}

@Injectable()
export class InvoiceAdjustmentRepository extends InvoicePartRepository<InvoiceAdjustment> {
  constructor(
    @InjectRepository(InvoiceAdjustment)
    repository: Repository<InvoiceAdjustment>,
  ) {
    super(repository);
  }
}

export interface IInvoiceAttachmentRecord {
  id: string;
  documentId: string;
  documentVersionId: string;
  caption: string | null;
  title: string;
  fileName: string;
  versionNumber: number;
}

@Injectable()
export class InvoiceAttachmentRepository extends InvoicePartRepository<InvoiceAttachment> {
  constructor(
    @InjectRepository(InvoiceAttachment)
    repository: Repository<InvoiceAttachment>,
  ) {
    super(repository);
  }

  async listWithFiles(
    scope: Scope,
    invoiceId: string,
  ): Promise<IInvoiceAttachmentRecord[]> {
    const query = await this.createScopedQueryBuilder(scope, 'attachment');
    const rows = await query
      .innerJoin(Document, 'document', 'document.id = attachment.documentId')
      .innerJoin(
        DocumentVersion,
        'version',
        'version.id = attachment.documentVersionId',
      )
      .andWhere('attachment.invoiceId = :invoiceId', { invoiceId })
      .select([
        'attachment.id AS "id"',
        'attachment.documentId AS "documentId"',
        'attachment.documentVersionId AS "documentVersionId"',
        'attachment.caption AS "caption"',
        'document.title AS "title"',
        'version.fileName AS "fileName"',
        'version.versionNumber AS "versionNumber"',
      ])
      .orderBy('attachment.position', 'ASC')
      .getRawMany<IInvoiceAttachmentRecord>();
    return rows.map((row) => ({
      ...row,
      versionNumber: Number(row.versionNumber),
    }));
  }
}
