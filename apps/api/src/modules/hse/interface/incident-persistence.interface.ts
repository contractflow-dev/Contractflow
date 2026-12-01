import type {
  ContractRole,
  HseCorrectiveActionListQuery,
  HseIncidentListQuery,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import type { IUnitOfWork } from '../../../common/application/unit-of-work.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { Contract } from '../../contract/entities/contract.entity';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import type { ContractSite } from '../../site-operations/entities/contract-site.entity';
import type { HseCorrectiveAction } from '../entities/hse-corrective-action.entity';
import type { HseIncidentPerson } from '../entities/hse-incident-person.entity';
import type { HseIncident } from '../entities/hse-incident.entity';

export const INCIDENT_UNIT_OF_WORK = Symbol('INCIDENT_UNIT_OF_WORK');
export const INCIDENT_READER = Symbol('INCIDENT_READER');

type Scope = IContractCompanyScope;
type Page = { skip: number; take: number };

export interface IIncidentContext {
  memberships: {
    findActiveForUpdate(
      scope: Scope,
      userId: string,
    ): Promise<CompanyUser | null>;
  };
  parties: {
    findOwnForShare(scope: Scope): Promise<ContractParty | null>;
  };
  roleAssignments: {
    hasActiveRoleForShare(
      scope: Scope,
      companyUserId: string,
      contractPartyId: string,
      role: ContractRole,
    ): Promise<boolean>;
    /** Whether the member holds any active role through the party. */
    hasAnyActiveRole(
      scope: Scope,
      companyUserId: string,
      contractPartyId: string,
    ): Promise<boolean>;
  };
  contracts: {
    findActiveForLock(
      scope: Scope,
      companyUserId: string,
      mode: 'share' | 'update',
    ): Promise<Contract | null>;
  };
  sites: {
    findForShare(scope: Scope, siteId: string): Promise<ContractSite | null>;
  };
  incidents: {
    findForUpdate(
      scope: Scope,
      incidentId: string,
    ): Promise<HseIncident | null>;
    append(scope: Scope, data: Partial<HseIncident>): Promise<HseIncident>;
    update(
      scope: Scope,
      incidentId: string,
      changes: Partial<HseIncident>,
    ): Promise<HseIncident>;
    nextSequence(scope: Scope): Promise<number>;
  };
  people: {
    replace(
      scope: Scope,
      incidentId: string,
      rows: Array<Partial<HseIncidentPerson>>,
    ): Promise<void>;
  };
  actions: {
    findForUpdate(
      scope: Scope,
      actionId: string,
    ): Promise<HseCorrectiveAction | null>;
    append(
      scope: Scope,
      data: Partial<HseCorrectiveAction>,
    ): Promise<HseCorrectiveAction>;
    update(
      scope: Scope,
      actionId: string,
      changes: Partial<HseCorrectiveAction>,
    ): Promise<HseCorrectiveAction>;
    listForIncident(
      scope: Scope,
      incidentId: string,
    ): Promise<HseCorrectiveAction[]>;
  };
  activity: {
    record(scope: Scope, entry: ActivityEntryInput): Promise<void>;
  };
}

export type IIncidentUnitOfWork = IUnitOfWork<IIncidentContext>;

export interface IIncidentReader {
  ownPartyId(scope: Scope): Promise<string | null>;
  /** The contract's time zone and currency. */
  contractTerms(
    scope: Scope,
  ): Promise<{ timezone: string; currencyCode: string } | null>;
  listIncidents(
    scope: Scope,
    filters: HseIncidentListQuery,
    page: Page,
  ): Promise<{ items: HseIncident[]; total: number }>;
  findIncident(scope: Scope, incidentId: string): Promise<HseIncident | null>;
  allIncidents(scope: Scope): Promise<HseIncident[]>;
  people(scope: Scope, incidentId: string): Promise<HseIncidentPerson[]>;
  actionsFor(
    scope: Scope,
    incidentIds: string[],
  ): Promise<HseCorrectiveAction[]>;
  listActions(
    scope: Scope,
    filters: HseCorrectiveActionListQuery & { today: string },
    page: Page,
  ): Promise<{ items: HseCorrectiveAction[]; total: number }>;
  allActions(scope: Scope): Promise<HseCorrectiveAction[]>;
  findAction(
    scope: Scope,
    actionId: string,
  ): Promise<HseCorrectiveAction | null>;
  siteNames(scope: Scope, siteIds: string[]): Promise<Map<string, string>>;
  memberNames(companyUserIds: string[]): Promise<Map<string, string>>;
  incidentReferences(
    scope: Scope,
    incidentIds: string[],
  ): Promise<Map<string, string>>;
  /** Members holding an active role through the party, with their names. */
  partyMembers(
    scope: Scope,
    contractPartyId: string,
  ): Promise<Array<{ companyUserId: string; name: string }>>;
  awardedPartyId(scope: Scope): Promise<string | null>;
  /** Sites that aren't closed. */
  openSites(scope: Scope): Promise<Array<{ id: string; name: string }>>;
}
