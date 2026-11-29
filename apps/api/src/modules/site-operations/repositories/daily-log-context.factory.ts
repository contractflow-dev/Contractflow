import type { EntityManager } from 'typeorm';
import { EContractSiteStatus } from '@contractflow/contracts-schema';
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
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { CompanyUserRepository } from '../../identity/repositories/company-user.respository';
import { ContractSite } from '../entities/contract-site.entity';
import {
  SiteDailyLogAttachment,
  SiteDailyLogEquipment,
  SiteDailyLogLabour,
  SiteDailyLogVisitor,
} from '../entities/site-daily-log-lines.entity';
import { SiteDailyLog } from '../entities/site-daily-log.entity';
import type {
  IDailyLogContext,
  IDailyLogReader,
} from '../interface/daily-log-persistence.interface';
import { ContractSiteRepository } from './contract-site.repository';
import {
  SiteDailyLogAttachmentRepository,
  SiteDailyLogEquipmentRepository,
  SiteDailyLogLabourRepository,
  SiteDailyLogVisitorRepository,
} from './site-daily-log-lines.repositories';
import { SiteDailyLogRepository } from './site-daily-log.repository';

/** The repositories one daily log transaction uses, on one EntityManager. */
function repositoriesFor(manager: EntityManager) {
  return {
    memberships: new CompanyUserRepository(manager.getRepository(CompanyUser)),
    parties: new ContractPartyRepository(manager.getRepository(ContractParty)),
    roleAssignments: new ContractRoleAssignmentRepository(
      manager.getRepository(ContractRoleAssignment),
    ),
    contracts: new ContractRepository(manager.getRepository(Contract)),
    sites: new ContractSiteRepository(manager.getRepository(ContractSite)),
    documents: new DocumentRepository(manager.getRepository(Document)),
    activity: new ActivityLogRepository(manager.getRepository(ActivityLog)),
    logs: new SiteDailyLogRepository(manager.getRepository(SiteDailyLog)),
    labour: new SiteDailyLogLabourRepository(
      manager.getRepository(SiteDailyLogLabour),
    ),
    equipment: new SiteDailyLogEquipmentRepository(
      manager.getRepository(SiteDailyLogEquipment),
    ),
    visitors: new SiteDailyLogVisitorRepository(
      manager.getRepository(SiteDailyLogVisitor),
    ),
    attachments: new SiteDailyLogAttachmentRepository(
      manager.getRepository(SiteDailyLogAttachment),
    ),
  };
}

export class TypeOrmDailyLogContext implements IDailyLogContext {
  readonly memberships: IDailyLogContext['memberships'];
  readonly parties: IDailyLogContext['parties'];
  readonly roleAssignments: IDailyLogContext['roleAssignments'];
  readonly contracts: IDailyLogContext['contracts'];
  readonly sites: IDailyLogContext['sites'];
  readonly logs: IDailyLogContext['logs'];
  readonly labour: IDailyLogContext['labour'];
  readonly equipment: IDailyLogContext['equipment'];
  readonly visitors: IDailyLogContext['visitors'];
  readonly attachments: IDailyLogContext['attachments'];
  readonly documents: IDailyLogContext['documents'];
  readonly activity: IDailyLogContext['activity'];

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
    };
    this.roleAssignments = {
      hasActiveRoleForShare: (scope, companyUserId, partyId, role) =>
        r.roleAssignments.hasActiveRoleForShare(
          { companyId: scope.companyId },
          companyUserId,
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
    this.sites = {
      findForShare: (scope, siteId) =>
        r.sites.findOne(scope, {
          where: { id: siteId },
          lock: { mode: 'pessimistic_read' },
        }),
    };
    this.logs = {
      findForUpdate: (scope, id) => r.logs.findForUpdate(scope, id),
      append: (scope, data) => r.logs.append(scope, data),
      update: (scope, id, changes) => r.logs.update(scope, id, changes),
      delete: (scope, id) => r.logs.delete(scope, id),
      findCurrentForDay: (scope, siteId, day) =>
        r.logs.findCurrentForDay(scope, siteId, day),
      findOpenCorrection: (scope, id) => r.logs.findOpenCorrection(scope, id),
    };
    this.labour = {
      replace: (scope, id, rows) => r.labour.replace(scope, id, rows as never),
      listForLog: (scope, id) => r.labour.listForLog(scope, id),
    };
    this.equipment = {
      replace: (scope, id, rows) =>
        r.equipment.replace(scope, id, rows as never),
      listForLog: (scope, id) => r.equipment.listForLog(scope, id),
    };
    this.visitors = {
      replace: (scope, id, rows) =>
        r.visitors.replace(scope, id, rows as never),
      listForLog: (scope, id) => r.visitors.listForLog(scope, id),
    };
    this.attachments = {
      replace: (scope, id, rows) =>
        r.attachments.replace(scope, id, rows as never),
      listForLog: (scope, id) => r.attachments.listForLog(scope, id),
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

export class DailyLogContextFactory implements ITransactionContextFactory<IDailyLogContext> {
  create(manager: EntityManager): IDailyLogContext {
    return new TypeOrmDailyLogContext(manager);
  }
}

export class TypeOrmDailyLogReader implements IDailyLogReader {
  private readonly r: ReturnType<typeof repositoriesFor>;

  constructor(private readonly manager: EntityManager) {
    this.r = repositoriesFor(manager);
  }

  ownPartyId: IDailyLogReader['ownPartyId'] = async (scope) =>
    (
      await this.manager.getRepository(ContractParty).findOne({
        where: { contractId: scope.contractId, companyId: scope.companyId },
        select: { id: true },
      })
    )?.id ?? null;

  contractTerms: IDailyLogReader['contractTerms'] = async (scope) => {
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
    return {
      startDate: toDateOnly(contract.startDate),
      endDate: toDateOnly(contract.revisedEndDate ?? contract.endDate),
      timezone: contract.timezone,
    };
  };

  activeSites: IDailyLogReader['activeSites'] = async (scope) =>
    (await this.r.sites.findByStatus(EContractSiteStatus.ACTIVE, scope)).map(
      (site) => ({
        id: site.id,
        createdAt: site.createdAt,
      }),
    );

  listLogs: IDailyLogReader['listLogs'] = (scope, visibility, filters, page) =>
    this.r.logs.findVisiblePage(scope, visibility, filters, page);

  findLog: IDailyLogReader['findLog'] = (scope, visibility, id) =>
    this.r.logs.findVisible(scope, visibility, id);

  findForRange: IDailyLogReader['findForRange'] = (
    scope,
    visibility,
    from,
    to,
  ) => this.r.logs.findForRange(scope, visibility, from, to);

  findVersions: IDailyLogReader['findVersions'] = (
    scope,
    visibility,
    siteId,
    day,
  ) => this.r.logs.findVersions(scope, visibility, siteId, day);

  findPreviousSubmitted: IDailyLogReader['findPreviousSubmitted'] = (
    scope,
    siteId,
    day,
  ) => this.r.logs.findPreviousSubmitted(scope, siteId, day);

  labour: IDailyLogReader['labour'] = (scope, ids) =>
    this.r.labour.listForLogs(scope, ids);

  equipment: IDailyLogReader['equipment'] = (scope, id) =>
    this.r.equipment.listForLog(scope, id);

  visitors: IDailyLogReader['visitors'] = (scope, id) =>
    this.r.visitors.listForLog(scope, id);

  attachments: IDailyLogReader['attachments'] = (scope, id) =>
    this.r.attachments.listWithFiles(scope, id);
}
