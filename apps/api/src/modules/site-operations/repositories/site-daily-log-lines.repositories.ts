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
  SiteDailyLogAttachment,
  SiteDailyLogEquipment,
  SiteDailyLogLabour,
  SiteDailyLogVisitor,
} from '../entities/site-daily-log-lines.entity';

type Scope = IContractScope;
type Line = ObjectLiteral & {
  id: string;
  contractId: string;
  siteDailyLogId: string;
};

/**
 * A log's lines, replaced as a whole while it is a draft. The database
 * refuses any change to the lines of a submitted log.
 */
abstract class DailyLogLineRepository<
  Entity extends Line,
> extends ContractScopedRepository<Entity> {
  async replace(
    scope: Scope,
    logId: string,
    rows: Array<DeepPartial<Entity>>,
  ): Promise<void> {
    await this.repository.delete({
      contractId: scope.contractId,
      siteDailyLogId: logId,
    } as never);
    await this.saveMany(
      scope,
      this.createMany(
        scope,
        rows.map(
          (row) => ({ ...row, siteDailyLogId: logId }) as DeepPartial<Entity>,
        ),
      ),
    );
  }

  listForLog(scope: Scope, logId: string) {
    return this.findAll(scope, {
      where: { siteDailyLogId: logId } as never,
      order: { createdAt: 'ASC', id: 'ASC' } as never,
    });
  }

  listForLogs(scope: Scope, logIds: string[]) {
    if (!logIds.length) return Promise.resolve([] as Entity[]);
    return this.findAll(scope, {
      where: { siteDailyLogId: In(logIds) } as never,
    });
  }
}

@Injectable()
export class SiteDailyLogLabourRepository extends DailyLogLineRepository<SiteDailyLogLabour> {
  constructor(
    @InjectRepository(SiteDailyLogLabour)
    repository: Repository<SiteDailyLogLabour>,
  ) {
    super(repository);
  }
}

@Injectable()
export class SiteDailyLogEquipmentRepository extends DailyLogLineRepository<SiteDailyLogEquipment> {
  constructor(
    @InjectRepository(SiteDailyLogEquipment)
    repository: Repository<SiteDailyLogEquipment>,
  ) {
    super(repository);
  }
}

@Injectable()
export class SiteDailyLogVisitorRepository extends DailyLogLineRepository<SiteDailyLogVisitor> {
  constructor(
    @InjectRepository(SiteDailyLogVisitor)
    repository: Repository<SiteDailyLogVisitor>,
  ) {
    super(repository);
  }
}

/** A log's attachment with its document's title and file. */
export interface IDailyLogAttachmentRecord {
  id: string;
  documentId: string;
  documentVersionId: string;
  caption: string | null;
  title: string;
  fileName: string;
  versionNumber: number;
}

@Injectable()
export class SiteDailyLogAttachmentRepository extends DailyLogLineRepository<SiteDailyLogAttachment> {
  constructor(
    @InjectRepository(SiteDailyLogAttachment)
    repository: Repository<SiteDailyLogAttachment>,
  ) {
    super(repository);
  }

  async listWithFiles(
    scope: Scope,
    logId: string,
  ): Promise<IDailyLogAttachmentRecord[]> {
    const query = await this.createScopedQueryBuilder(scope, 'attachment');
    const rows = await query
      .innerJoin(Document, 'document', 'document.id = attachment.documentId')
      .innerJoin(
        DocumentVersion,
        'version',
        'version.id = attachment.documentVersionId',
      )
      .andWhere('attachment.siteDailyLogId = :logId', { logId })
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
      .getRawMany<IDailyLogAttachmentRecord>();
    return rows.map((row) => ({
      ...row,
      versionNumber: Number(row.versionNumber),
    }));
  }
}
