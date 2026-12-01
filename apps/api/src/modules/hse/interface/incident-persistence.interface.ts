import type {
  ContractRole,
  EHseInspectionStatus,
  HseCorrectiveActionListQuery,
  HseIncidentListQuery,
  HseInspectionListQuery,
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
import type { HseInspectionFinding } from '../entities/hse-inspection-finding.entity';
import type { HseInspection } from '../entities/hse-inspection.entity';

/**
 * The HSE workspace's persistence: incidents, inspections and their
 * corrective actions share one unit of work.
 */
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
    listForFindings(
      scope: Scope,
      findingIds: string[],
    ): Promise<HseCorrectiveAction[]>;
  };
  inspections: {
    findForUpdate(
      scope: Scope,
      inspectionId: string,
    ): Promise<HseInspection | null>;
    append(scope: Scope, data: Partial<HseInspection>): Promise<HseInspection>;
    update(
      scope: Scope,
      inspectionId: string,
      changes: Partial<HseInspection>,
    ): Promise<HseInspection>;
    nextSequence(scope: Scope): Promise<number>;
  };
  findings: {
    listForInspection(
      scope: Scope,
      inspectionId: string,
    ): Promise<HseInspectionFinding[]>;
    findForUpdate(
      scope: Scope,
      findingId: string,
    ): Promise<HseInspectionFinding | null>;
    append(
      scope: Scope,
      data: Partial<HseInspectionFinding>,
    ): Promise<HseInspectionFinding>;
    update(
      scope: Scope,
      findingId: string,
      changes: Partial<HseInspectionFinding>,
    ): Promise<HseInspectionFinding>;
    delete(scope: Scope, findingId: string): Promise<void>;
    /** Callers hold the inspection's lock. */
    nextItemNumber(scope: Scope, inspectionId: string): Promise<number>;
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
  /** Incident actions and those of the inspections the party can read. */
  listActions(
    scope: Scope,
    filters: HseCorrectiveActionListQuery & { today: string; partyId: string },
    page: Page,
  ): Promise<{ items: HseCorrectiveAction[]; total: number }>;
  allActions(scope: Scope, partyId: string): Promise<HseCorrectiveAction[]>;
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

  /** The party's own inspections and the other side's completed ones. */
  listInspections(
    scope: Scope,
    partyId: string,
    filters: HseInspectionListQuery,
    page: Page,
  ): Promise<{ items: HseInspection[]; total: number }>;
  visibleInspections(scope: Scope, partyId: string): Promise<HseInspection[]>;
  findInspection(
    scope: Scope,
    inspectionId: string,
  ): Promise<HseInspection | null>;
  findingsFor(
    scope: Scope,
    inspectionIds: string[],
  ): Promise<HseInspectionFinding[]>;
  actionsForFindings(
    scope: Scope,
    findingIds: string[],
  ): Promise<HseCorrectiveAction[]>;
  /** Each finding's inspection, for a corrective action's link. */
  findingInspections(
    scope: Scope,
    findingIds: string[],
  ): Promise<
    Map<
      string,
      {
        inspectionId: string;
        referenceNumber: string;
        contractPartyId: string;
        status: EHseInspectionStatus;
      }
    >
  >;
  /** Members with one of the roles through the party, with their names. */
  partyMembersWithRoles(
    scope: Scope,
    contractPartyId: string,
    roles: readonly string[],
  ): Promise<Array<{ companyUserId: string; name: string }>>;
}
