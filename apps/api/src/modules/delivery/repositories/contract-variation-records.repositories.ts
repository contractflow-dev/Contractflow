import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { AppendOnlyContractScopedRepository } from '../../../common/database/repositories/appendonly-contract-scoped.repository';
import { ContractScopedRepository } from '../../../common/database/repositories/contract-scoped.repository';
import type { IContractScope } from '../../../common/database/repositories/contract-scope.interface';
import { DocumentVersion } from '../../cross-cutting/entities/document-version.entity';
import { Document } from '../../cross-cutting/entities/document.entity';
import {
  ContractVariationApproval,
  ContractVariationEvidence,
  ContractVariationHistory,
  ContractVariationImpact,
} from '../entities/contract-variation-records.entity';

type Scope = IContractScope;

/** A variation's supporting document with its title and file. */
export interface IVariationEvidenceRecord {
  id: string;
  variationId: string;
  documentId: string;
  documentVersionId: string;
  caption: string | null;
  title: string;
  fileName: string;
  versionNumber: number;
}

/**
 * The stages and milestones a variation names. Replaced as a whole while the
 * variation is editable.
 */
@Injectable()
export class ContractVariationImpactRepository extends ContractScopedRepository<ContractVariationImpact> {
  constructor(
    @InjectRepository(ContractVariationImpact)
    repository: Repository<ContractVariationImpact>,
  ) {
    super(repository);
  }

  async replace(
    scope: Scope,
    variationId: string,
    stageIds: string[],
    milestoneIds: string[],
  ): Promise<void> {
    await this.repository.delete({
      contractId: scope.contractId,
      variationId,
    });
    await this.saveMany(
      scope,
      this.createMany(scope, [
        ...stageIds.map((contractStageId) => ({
          variationId,
          contractStageId,
          milestoneId: null,
        })),
        ...milestoneIds.map((milestoneId) => ({
          variationId,
          contractStageId: null,
          milestoneId,
        })),
      ]),
    );
  }

  listForVariations(scope: Scope, variationIds: string[]) {
    if (!variationIds.length) return Promise.resolve([]);
    return this.findAll(scope, { where: { variationId: In(variationIds) } });
  }
}

/** A variation's supporting documents. Replaced while it is editable. */
@Injectable()
export class ContractVariationEvidenceRepository extends ContractScopedRepository<ContractVariationEvidence> {
  constructor(
    @InjectRepository(ContractVariationEvidence)
    repository: Repository<ContractVariationEvidence>,
  ) {
    super(repository);
  }

  async replace(
    scope: Scope,
    variationId: string,
    rows: Array<{
      documentId: string;
      documentVersionId: string;
      caption: string | null;
    }>,
  ): Promise<void> {
    await this.repository.delete({
      contractId: scope.contractId,
      variationId,
    });
    await this.saveMany(
      scope,
      this.createMany(
        scope,
        rows.map((row, index) => ({
          ...row,
          variationId,
          position: index + 1,
        })),
      ),
    );
  }

  countForVariation(scope: Scope, variationId: string) {
    return this.count(scope, { variationId });
  }

  /** The variation's documents with their titles and files, in order. */
  async listWithFiles(
    scope: Scope,
    variationId: string,
  ): Promise<IVariationEvidenceRecord[]> {
    const query = await this.createScopedQueryBuilder(scope, 'evidence');
    const rows = await query
      .innerJoin(Document, 'document', 'document.id = evidence.documentId')
      .innerJoin(
        DocumentVersion,
        'version',
        'version.id = evidence.documentVersionId',
      )
      .andWhere('evidence.variationId = :variationId', { variationId })
      .select([
        'evidence.id AS "id"',
        'evidence.variationId AS "variationId"',
        'evidence.documentId AS "documentId"',
        'evidence.documentVersionId AS "documentVersionId"',
        'evidence.caption AS "caption"',
        'document.title AS "title"',
        'version.fileName AS "fileName"',
        'version.versionNumber AS "versionNumber"',
      ])
      .orderBy('evidence.position', 'ASC')
      .getRawMany<IVariationEvidenceRecord>();
    return rows.map((row) => ({
      ...row,
      versionNumber: Number(row.versionNumber),
    }));
  }
}

/** Client decisions: append-only; the database refuses updates. */
@Injectable()
export class ContractVariationApprovalRepository extends AppendOnlyContractScopedRepository<ContractVariationApproval> {
  constructor(
    @InjectRepository(ContractVariationApproval)
    repository: Repository<ContractVariationApproval>,
  ) {
    super(repository);
  }

  append(scope: Scope, data: Partial<ContractVariationApproval>) {
    return this.save(scope, this.create(scope, data));
  }

  listForVariation(scope: Scope, variationId: string) {
    return this.findAll(scope, {
      where: { variationId },
      order: { decidedAt: 'ASC', id: 'ASC' },
    });
  }
}

/** Variation history: append-only; the database refuses updates. */
@Injectable()
export class ContractVariationHistoryRepository extends AppendOnlyContractScopedRepository<ContractVariationHistory> {
  constructor(
    @InjectRepository(ContractVariationHistory)
    repository: Repository<ContractVariationHistory>,
  ) {
    super(repository);
  }

  append(scope: Scope, data: Partial<ContractVariationHistory>) {
    return this.save(scope, this.create(scope, data));
  }

  listForVariation(scope: Scope, variationId: string) {
    return this.findAll(scope, {
      where: { variationId },
      order: { occurredAt: 'ASC', id: 'ASC' },
    });
  }
}
