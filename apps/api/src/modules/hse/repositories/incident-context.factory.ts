import { In, Not, type EntityManager } from 'typeorm';
import {
  EContractSiteStatus,
  EPartyType,
} from '@contractflow/contracts-schema';
import { buildActivityEntry } from '../../../common/application/activity-entry';
import type { ITransactionContextFactory } from '../../../common/database/transaction-context.factory.interface';
import { ContractParty } from '../../contract/entities/contract-party.entity';
import { ContractRoleAssignment } from '../../contract/entities/contract-role-assignment.entity';
import { Contract } from '../../contract/entities/contract.entity';
import { ContractPartyRepository } from '../../contract/repositories/contract-party.repository';
import { ContractRoleAssignmentRepository } from '../../contract/repositories/contract-role-assignment.repository';
import { ContractRepository } from '../../contract/repositories/contract.repository';
import { ActivityLog } from '../../cross-cutting/entities/activity-log.entity';
import { ActivityLogRepository } from '../../cross-cutting/repositories/activity-log.repository';
import { CompanyUser } from '../../identity/entities/company-user.entity';
import { CompanyUserRepository } from '../../identity/repositories/company-user.respository';
import { ContractSite } from '../../site-operations/entities/contract-site.entity';
import { ContractSiteRepository } from '../../site-operations/repositories/contract-site.repository';
import { HseCorrectiveAction } from '../entities/hse-corrective-action.entity';
import { HseIncidentPerson } from '../entities/hse-incident-person.entity';
import { HseIncident } from '../entities/hse-incident.entity';
import type {
  IIncidentContext,
  IIncidentReader,
} from '../interface/incident-persistence.interface';
import {
  HseCorrectiveActionRepository,
  HseIncidentPersonRepository,
  HseIncidentRepository,
} from './incident.repositories';

function repositoriesFor(manager: EntityManager) {
  return {
    memberships: new CompanyUserRepository(manager.getRepository(CompanyUser)),
    parties: new ContractPartyRepository(manager.getRepository(ContractParty)),
    roleAssignments: new ContractRoleAssignmentRepository(
      manager.getRepository(ContractRoleAssignment),
    ),
    contracts: new ContractRepository(manager.getRepository(Contract)),
    sites: new ContractSiteRepository(manager.getRepository(ContractSite)),
    activity: new ActivityLogRepository(manager.getRepository(ActivityLog)),
    incidents: new HseIncidentRepository(manager.getRepository(HseIncident)),
    people: new HseIncidentPersonRepository(
      manager.getRepository(HseIncidentPerson),
    ),
    actions: new HseCorrectiveActionRepository(
      manager.getRepository(HseCorrectiveAction),
    ),
  };
}

/** Members with an active role through a party, named from their accounts. */
async function partyMembers(
  manager: EntityManager,
  contractPartyId: string,
  companyUserId?: string,
) {
  const rows = (await manager.query(
    `SELECT DISTINCT cu."id" AS "companyUserId",
            TRIM(CONCAT(u."first_name", ' ', u."last_name")) AS "name"
       FROM "contract_role_assignment" a
       JOIN "company_user" cu ON cu."id" = a."company_user_id"
       JOIN "app_user" u ON u."id" = cu."user_id"
      WHERE a."contract_party_id" = $1
        AND a."revoked_at" IS NULL
        AND cu."status" = 'active'
        AND ($2::varchar IS NULL OR cu."id" = $2)
      ORDER BY "name"`,
    [contractPartyId, companyUserId ?? null],
  )) as Array<{ companyUserId: string; name: string }>;
  return rows;
}

export class TypeOrmIncidentContext implements IIncidentContext {
  readonly memberships: IIncidentContext['memberships'];
  readonly parties: IIncidentContext['parties'];
  readonly roleAssignments: IIncidentContext['roleAssignments'];
  readonly contracts: IIncidentContext['contracts'];
  readonly sites: IIncidentContext['sites'];
  readonly incidents: IIncidentContext['incidents'];
  readonly people: IIncidentContext['people'];
  readonly actions: IIncidentContext['actions'];
  readonly activity: IIncidentContext['activity'];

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
      hasActiveRoleForShare: (scope, memberId, partyId, role) =>
        r.roleAssignments.hasActiveRoleForShare(
          { companyId: scope.companyId },
          memberId,
          partyId,
          role,
        ),
      hasAnyActiveRole: async (_scope, memberId, partyId) =>
        (await partyMembers(manager, partyId, memberId)).length > 0,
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
    this.incidents = {
      findForUpdate: (scope, id) => r.incidents.findForUpdate(scope, id),
      append: (scope, data) => r.incidents.append(scope, data),
      update: (scope, id, changes) => r.incidents.update(scope, id, changes),
      nextSequence: (scope) => r.incidents.nextSequence(scope),
    };
    this.people = {
      replace: (scope, id, rows) => r.people.replace(scope, id, rows),
    };
    this.actions = {
      findForUpdate: (scope, id) => r.actions.findForUpdate(scope, id),
      append: (scope, data) => r.actions.append(scope, data),
      update: (scope, id, changes) => r.actions.update(scope, id, changes),
      listForIncident: (scope, id) => r.actions.listForIncident(scope, id),
    };
    this.activity = {
      record: async (scope, entry) => {
        await r.activity.append(scope, buildActivityEntry(entry));
      },
    };
  }
}

export class IncidentContextFactory implements ITransactionContextFactory<IIncidentContext> {
  create(manager: EntityManager): IIncidentContext {
    return new TypeOrmIncidentContext(manager);
  }
}

export class TypeOrmIncidentReader implements IIncidentReader {
  private readonly r: ReturnType<typeof repositoriesFor>;

  constructor(private readonly manager: EntityManager) {
    this.r = repositoriesFor(manager);
  }

  ownPartyId: IIncidentReader['ownPartyId'] = async (scope) =>
    (
      await this.manager.getRepository(ContractParty).findOne({
        where: { contractId: scope.contractId, companyId: scope.companyId },
        select: { id: true },
      })
    )?.id ?? null;

  awardedPartyId: IIncidentReader['awardedPartyId'] = async (scope) =>
    (
      await this.manager.getRepository(ContractParty).findOne({
        where: { contractId: scope.contractId, partyType: EPartyType.AWARDED },
        select: { id: true },
        order: { createdAt: 'ASC' },
      })
    )?.id ?? null;

  contractTerms: IIncidentReader['contractTerms'] = async (scope) => {
    const contract = await this.manager.getRepository(Contract).findOne({
      where: { id: scope.contractId },
      select: { id: true, timezone: true, currencyCode: true },
    });
    return contract
      ? { timezone: contract.timezone, currencyCode: contract.currencyCode }
      : null;
  };

  listIncidents: IIncidentReader['listIncidents'] = (scope, filters, page) =>
    this.r.incidents.findFilteredPage(scope, filters, page);

  findIncident: IIncidentReader['findIncident'] = (scope, id) =>
    this.r.incidents.findInContract(scope, id);

  allIncidents: IIncidentReader['allIncidents'] = (scope) =>
    this.r.incidents.listAll(scope);

  people: IIncidentReader['people'] = (scope, id) =>
    this.r.people.listForIncident(scope, id);

  actionsFor: IIncidentReader['actionsFor'] = (scope, ids) =>
    this.r.actions.listForIncidents(scope, ids);

  listActions: IIncidentReader['listActions'] = (scope, filters, page) =>
    this.r.actions.findFilteredPage(scope, filters, page);

  allActions: IIncidentReader['allActions'] = (scope) =>
    this.r.actions.listAll(scope);

  findAction: IIncidentReader['findAction'] = (scope, id) =>
    this.r.actions.findInContract(scope, id);

  siteNames: IIncidentReader['siteNames'] = async (scope, ids) => {
    if (!ids.length) return new Map();
    const sites = await this.manager.getRepository(ContractSite).find({
      where: { contractId: scope.contractId, id: In([...new Set(ids)]) },
      select: { id: true, name: true },
    });
    return new Map(sites.map(({ id, name }) => [id, name]));
  };

  memberNames: IIncidentReader['memberNames'] = async (ids) => {
    if (!ids.length) return new Map();
    const rows = (await this.manager.query(
      `SELECT cu."id", TRIM(CONCAT(u."first_name", ' ', u."last_name")) AS "name"
         FROM "company_user" cu JOIN "app_user" u ON u."id" = cu."user_id"
        WHERE cu."id" = ANY($1)`,
      [[...new Set(ids)]],
    )) as Array<{ id: string; name: string }>;
    return new Map(rows.map(({ id, name }) => [id, name]));
  };

  incidentReferences: IIncidentReader['incidentReferences'] = async (
    scope,
    ids,
  ) => {
    if (!ids.length) return new Map();
    const incidents = await this.manager.getRepository(HseIncident).find({
      where: { contractId: scope.contractId, id: In([...new Set(ids)]) },
      select: { id: true, referenceNumber: true },
    });
    return new Map(
      incidents.map(({ id, referenceNumber }) => [id, referenceNumber]),
    );
  };

  openSites: IIncidentReader['openSites'] = (scope) =>
    this.manager.getRepository(ContractSite).find({
      where: {
        contractId: scope.contractId,
        status: Not(EContractSiteStatus.CLOSED),
      },
      select: { id: true, name: true },
      order: { name: 'ASC' },
    });

  partyMembers: IIncidentReader['partyMembers'] = (_scope, partyId) =>
    partyMembers(this.manager, partyId);
}
