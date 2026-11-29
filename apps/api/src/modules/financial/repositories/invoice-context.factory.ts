import type { EntityManager } from 'typeorm';
import { EPartyType } from '@contractflow/contracts-schema';
import { buildActivityEntry } from '../../../common/application/activity-entry';
import type { ITransactionContextFactory } from '../../../common/database/transaction-context.factory.interface';
import { toDateOnly } from '../../../common/dto/response-values';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../contract/entities/contract-role-assignment.entity';
import { Contract } from '../../contract/entities/contract.entity';
import { ContractPartyRepository } from '../../contract/repositories/contract-party.repository';
import { ContractRoleAssignmentRepository } from '../../contract/repositories/contract-role-assignment.repository';
import { ContractRepository } from '../../contract/repositories/contract.repository';
import { ActivityLog } from '../../cross-cutting/entities/activity-log.entity';
import { Document } from '../../cross-cutting/entities/document.entity';
import { ActivityLogRepository } from '../../cross-cutting/repositories/activity-log.repository';
import { DocumentRepository } from '../../cross-cutting/repositories/document.repository';
import { ContractStage } from '../../delivery/entities/contract-stage.entity';
import { Milestone } from '../../delivery/entities/milestone.entity';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { CompanyUserRepository } from '../../identity/repositories/company-user.respository';
import {
  InvoiceAdjustment,
  InvoiceAttachment,
  InvoiceLineItem,
} from '../entities/invoice-parts.entity';
import { Invoice } from '../entities/invoice.entity';
import { Payment } from '../entities/payment.entity';
import type {
  IBillableMilestoneRow,
  IInvoiceContext,
  IInvoiceReader,
} from '../interface/invoice-persistence.interface';
import {
  InvoiceAdjustmentRepository,
  InvoiceAttachmentRepository,
  InvoiceLineItemRepository,
} from './invoice-parts.repositories';
import { InvoiceRepository } from './invoice.repository';
import { PaymentRepository } from './payment.repository';

function repositoriesFor(manager: EntityManager) {
  return {
    memberships: new CompanyUserRepository(manager.getRepository(CompanyUser)),
    parties: new ContractPartyRepository(manager.getRepository(ContractParty)),
    roleAssignments: new ContractRoleAssignmentRepository(
      manager.getRepository(ContractRoleAssignment),
    ),
    contracts: new ContractRepository(manager.getRepository(Contract)),
    documents: new DocumentRepository(manager.getRepository(Document)),
    activity: new ActivityLogRepository(manager.getRepository(ActivityLog)),
    invoices: new InvoiceRepository(manager.getRepository(Invoice)),
    payments: new PaymentRepository(manager.getRepository(Payment)),
    lines: new InvoiceLineItemRepository(
      manager.getRepository(InvoiceLineItem),
    ),
    adjustments: new InvoiceAdjustmentRepository(
      manager.getRepository(InvoiceAdjustment),
    ),
    attachments: new InvoiceAttachmentRepository(
      manager.getRepository(InvoiceAttachment),
    ),
  };
}

/** Approved payment milestones of the contract, with their stage names. */
async function billableMilestones(
  manager: EntityManager,
  contractId: string,
): Promise<IBillableMilestoneRow[]> {
  const rows = await manager
    .getRepository(Milestone)
    .createQueryBuilder('milestone')
    .leftJoin(ContractStage, 'stage', 'stage.id = milestone.contractStageId')
    .where('milestone.contractId = :contractId', { contractId })
    .andWhere('milestone.isPaymentMilestone = true')
    .andWhere('milestone.amountMinor IS NOT NULL')
    .andWhere('milestone.approvedBps > 0')
    .select([
      'milestone.id AS "id"',
      'milestone.title AS "title"',
      'stage.name AS "stageName"',
      'milestone.amount_minor::text AS "amountMinor"',
      'milestone.approved_bps AS "approvedBps"',
    ])
    .orderBy('stage.sequence', 'ASC')
    .addOrderBy('milestone.sequence', 'ASC')
    .getRawMany<IBillableMilestoneRow>();
  return rows.map((row) => ({ ...row, approvedBps: Number(row.approvedBps) }));
}

export class TypeOrmInvoiceContext implements IInvoiceContext {
  readonly memberships: IInvoiceContext['memberships'];
  readonly parties: IInvoiceContext['parties'];
  readonly roleAssignments: IInvoiceContext['roleAssignments'];
  readonly contracts: IInvoiceContext['contracts'];
  readonly invoices: IInvoiceContext['invoices'];
  readonly payments: IInvoiceContext['payments'];
  readonly lines: IInvoiceContext['lines'];
  readonly adjustments: IInvoiceContext['adjustments'];
  readonly attachments: IInvoiceContext['attachments'];
  readonly documents: IInvoiceContext['documents'];
  readonly activity: IInvoiceContext['activity'];

  constructor(manager: EntityManager) {
    const r = repositoriesFor(manager);
    this.memberships = {
      findActiveForUpdate: (scope, userId) =>
        r.memberships.findActiveMemberForUpdate(
          { companyId: scope.companyId },
          userId,
        ),
    };
    this.parties = {
      findOwnForShare: (scope) =>
        r.parties.findByCompanyForShare(scope, scope.companyId),
      findAwardingForShare: (scope) =>
        manager.getRepository(ContractParty).findOne({
          where: {
            contractId: scope.contractId,
            partyType: EPartyType.AWARDING,
          },
          lock: { mode: 'pessimistic_read' },
        }),
    };
    this.roleAssignments = {
      hasActiveRoleForShare: (scope, memberId, partyId, role) =>
        r.roleAssignments.hasActiveRoleForShare(
          { companyId: scope.companyId },
          memberId,
          partyId,
          role,
        ),
    };
    this.contracts = {
      findActiveForLock: (scope, companyUserId, mode) =>
        r.contracts.findActiveForLock(
          {
            companyId: scope.companyId,
            companyUserId,
            includeCompanyAdminOversight: false,
          },
          scope.contractId,
          mode,
        ),
    };
    this.invoices = {
      findForUpdate: (scope, id) => r.invoices.findForUpdate(scope, id),
      append: (scope, data) => r.invoices.append(scope, data),
      update: (scope, id, changes) => r.invoices.update(scope, id, changes),
      delete: (scope, id) => r.invoices.delete(scope, id),
      nextSequence: (scope) => r.invoices.nextSequence(scope),
      findResubmission: (scope, id) => r.invoices.findResubmission(scope, id),
      billedGross: (scope, exclude) => r.invoices.billedGross(scope, exclude),
      advanceRecovered: (scope, exclude) =>
        r.invoices.advanceRecovered(scope, exclude),
      invoicedByMilestone: (scope, ids, exclude) =>
        r.invoices.invoicedByMilestone(scope, ids, exclude),
      billableMilestones: (scope) =>
        billableMilestones(manager, scope.contractId),
    };
    this.payments = {
      findForUpdate: (scope, id) => r.payments.findForUpdate(scope, id),
      append: (scope, data) => r.payments.append(scope, data),
      update: (scope, id, changes) => r.payments.update(scope, id, changes),
      nextSequence: (scope) => r.payments.nextSequence(scope),
      findByIdempotencyKey: (scope, key) =>
        r.payments.findByIdempotencyKey(scope, key),
      openTotalForInvoice: (scope, id) =>
        r.payments.openTotalForInvoice(scope, id),
    };
    this.lines = {
      replace: (scope, id, rows) => r.lines.replace(scope, id, rows as never),
      listForInvoice: (scope, id) => r.lines.listForInvoice(scope, id),
    };
    this.adjustments = {
      replace: (scope, id, rows) =>
        r.adjustments.replace(scope, id, rows as never),
      listForInvoice: (scope, id) => r.adjustments.listForInvoice(scope, id),
    };
    this.attachments = {
      replace: (scope, id, rows) =>
        r.attachments.replace(scope, id, rows as never),
      listForInvoice: (scope, id) => r.attachments.listForInvoice(scope, id),
    };
    this.documents = {
      findEvidenceCandidates: async (scope, documentIds) => {
        const documents = await r.documents.findManyVisibleInContractForShare(
          scope,
          documentIds,
        );
        const versions = await r.documents.latestAvailableVersions(
          documents.map(({ id }) => id),
        );
        return documents.map((document) => ({
          documentId: document.id,
          ownerCompanyId: document.ownerCompanyId,
          category: document.category,
          visibility: document.visibility,
          title: document.title,
          currentVersionId: versions.get(document.id)?.id ?? null,
        }));
      },
    };
    this.activity = {
      record: async (scope, entry) => {
        await r.activity.append(scope, buildActivityEntry(entry));
      },
    };
  }
}

export class InvoiceContextFactory implements ITransactionContextFactory<IInvoiceContext> {
  create(manager: EntityManager): IInvoiceContext {
    return new TypeOrmInvoiceContext(manager);
  }
}

export class TypeOrmInvoiceReader implements IInvoiceReader {
  private readonly r: ReturnType<typeof repositoriesFor>;

  constructor(private readonly manager: EntityManager) {
    this.r = repositoriesFor(manager);
  }

  ownPartyId: IInvoiceReader['ownPartyId'] = async (scope) =>
    (
      await this.manager.getRepository(ContractParty).findOne({
        where: { contractId: scope.contractId, companyId: scope.companyId },
        select: { id: true },
      })
    )?.id ?? null;

  contractTerms: IInvoiceReader['contractTerms'] = async (scope) => {
    const contract = await this.manager
      .getRepository(Contract)
      .createQueryBuilder('contract')
      .where('contract.id = :contractId', { contractId: scope.contractId })
      .andWhere(
        'EXISTS (SELECT 1 FROM "contract_party" "party" WHERE "party"."contract_id" = "contract"."id" AND "party"."company_id" = :companyId)',
        { companyId: scope.companyId },
      )
      .getOne();
    if (!contract) return null;
    const end = toDateOnly(contract.revisedEndDate ?? contract.endDate);
    const [y, m, d] = end.split('-').map(Number);
    const release = new Date(
      Date.UTC(y, m - 1, d + contract.defectsLiabilityDays),
    )
      .toISOString()
      .slice(0, 10);
    return {
      currencyCode: contract.currencyCode,
      originalValueMinor: contract.originalValueMinor,
      currentValueMinor: contract.currentValueMinor,
      advancePaymentRateBps: contract.advancePaymentRateBps,
      retentionReleaseDate: release,
    };
  };

  listInvoices: IInvoiceReader['listInvoices'] = (
    scope,
    visibility,
    filters,
    page,
  ) => this.r.invoices.findVisiblePage(scope, visibility, filters, page);

  findInvoice: IInvoiceReader['findInvoice'] = (scope, visibility, id) =>
    this.r.invoices.findVisible(scope, visibility, id);

  findResubmission: IInvoiceReader['findResubmission'] = (scope, id) =>
    this.r.invoices.findResubmission(scope, id);

  findById: IInvoiceReader['findById'] = (scope, id) =>
    this.r.invoices.findById(scope, id);

  lines: IInvoiceReader['lines'] = async (scope, invoiceId) => {
    const lines = await this.r.lines.listForInvoice(scope, invoiceId);
    if (!lines.length) return [];
    const milestones = await this.manager.getRepository(Milestone).find({
      where: lines.map(({ milestoneId }) => ({
        id: milestoneId,
        contractId: scope.contractId,
      })),
      select: { id: true, title: true },
    });
    const titles = new Map(milestones.map(({ id, title }) => [id, title]));
    return lines
      .sort((a, b) => a.lineNumber - b.lineNumber)
      .map((line) =>
        Object.assign(line, {
          milestoneTitle: titles.get(line.milestoneId) ?? 'Milestone',
        }),
      );
  };

  adjustments: IInvoiceReader['adjustments'] = (scope, ids) =>
    this.r.adjustments.listForInvoices(scope, ids);

  attachments: IInvoiceReader['attachments'] = (scope, id) =>
    this.r.attachments.listWithFiles(scope, id);

  submittedInvoices: IInvoiceReader['submittedInvoices'] = (scope) =>
    this.r.invoices.listSubmitted(scope);

  listPayments: IInvoiceReader['listPayments'] = (
    scope,
    visibility,
    filters,
    page,
  ) => this.r.payments.findVisiblePage(scope, visibility, filters, page);

  findPayment: IInvoiceReader['findPayment'] = (scope, visibility, id) =>
    this.r.payments.findVisible(scope, visibility, id);

  paymentCounts: IInvoiceReader['paymentCounts'] = (scope, visibility) =>
    this.r.payments.countByStatus(scope, visibility);

  billedGross: IInvoiceReader['billedGross'] = (scope, exclude) =>
    this.r.invoices.billedGross(scope, exclude);

  advanceRecovered: IInvoiceReader['advanceRecovered'] = (scope, exclude) =>
    this.r.invoices.advanceRecovered(scope, exclude);

  invoicedByMilestone: IInvoiceReader['invoicedByMilestone'] = (
    scope,
    ids,
    exclude,
  ) => this.r.invoices.invoicedByMilestone(scope, ids, exclude);

  billableMilestones: IInvoiceReader['billableMilestones'] = (scope) =>
    billableMilestones(this.manager, scope.contractId);
}
