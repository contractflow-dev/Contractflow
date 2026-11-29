import type {
  ContractRole,
  SiteDailyLogListQuery,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import type { IUnitOfWork } from '../../../common/application/unit-of-work.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { Contract } from '../../contract/entities/contract.entity';
import type { IEvidenceCandidate } from '../../delivery/interface/milestone-workflow-persistence.interface';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import type { ContractSite } from '../entities/contract-site.entity';
import type {
  SiteDailyLogAttachment,
  SiteDailyLogEquipment,
  SiteDailyLogLabour,
  SiteDailyLogVisitor,
} from '../entities/site-daily-log-lines.entity';
import type { SiteDailyLog } from '../entities/site-daily-log.entity';
import type { IDailyLogAttachmentRecord } from '../repositories/site-daily-log-lines.repositories';
import type { IDailyLogVisibility } from '../repositories/site-daily-log.repository';

export const DAILY_LOG_UNIT_OF_WORK = Symbol('DAILY_LOG_UNIT_OF_WORK');
export const DAILY_LOG_READER = Symbol('DAILY_LOG_READER');

type Scope = IContractCompanyScope;

/** A line table's port: replaced as a whole, listed in order. */
interface LinesPort<Row> {
  replace(
    scope: Scope,
    logId: string,
    rows: Array<Partial<Row>>,
  ): Promise<void>;
  listForLog(scope: Scope, logId: string): Promise<Row[]>;
}

/** The operations of one daily log transaction. */
export interface IDailyLogContext {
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
  };
  contracts: {
    /** The unarchived contract the member holds a role on, locked. */
    findActiveForLock(
      scope: Scope,
      companyUserId: string,
      mode: 'share' | 'update',
    ): Promise<Contract | null>;
  };
  sites: {
    findForShare(scope: Scope, siteId: string): Promise<ContractSite | null>;
  };
  logs: {
    findForUpdate(scope: Scope, logId: string): Promise<SiteDailyLog | null>;
    append(scope: Scope, data: Partial<SiteDailyLog>): Promise<SiteDailyLog>;
    update(
      scope: Scope,
      logId: string,
      changes: Partial<SiteDailyLog>,
    ): Promise<SiteDailyLog>;
    delete(scope: Scope, logId: string): Promise<void>;
    findCurrentForDay(
      scope: Scope,
      siteId: string,
      logDate: string,
    ): Promise<SiteDailyLog[]>;
    findOpenCorrection(
      scope: Scope,
      logId: string,
    ): Promise<SiteDailyLog | null>;
  };
  labour: LinesPort<SiteDailyLogLabour>;
  equipment: LinesPort<SiteDailyLogEquipment>;
  visitors: LinesPort<SiteDailyLogVisitor>;
  attachments: LinesPort<SiteDailyLogAttachment>;
  documents: {
    findEvidenceCandidates(
      scope: Scope,
      documentIds: string[],
    ): Promise<IEvidenceCandidate[]>;
  };
  activity: {
    record(scope: Scope, entry: ActivityEntryInput): Promise<void>;
  };
}

export type IDailyLogUnitOfWork = IUnitOfWork<IDailyLogContext>;

/** The contract's dates and time zone, for days and the calendar. */
export interface IDailyLogContractTerms {
  startDate: string;
  /** The revised end date when there is one, otherwise the end date. */
  endDate: string;
  timezone: string;
}

/** Reads outside a transaction, within an authorized scope. */
export interface IDailyLogReader {
  ownPartyId(scope: Scope): Promise<string | null>;
  contractTerms(scope: Scope): Promise<IDailyLogContractTerms | null>;
  /** Sites that take logs, with the day they were added. */
  activeSites(scope: Scope): Promise<Array<{ id: string; createdAt: Date }>>;
  listLogs(
    scope: Scope,
    visibility: IDailyLogVisibility,
    filters: SiteDailyLogListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: SiteDailyLog[]; total: number }>;
  findLog(
    scope: Scope,
    visibility: IDailyLogVisibility,
    logId: string,
  ): Promise<SiteDailyLog | null>;
  findForRange(
    scope: Scope,
    visibility: IDailyLogVisibility,
    fromDay: string,
    toDay: string,
  ): Promise<SiteDailyLog[]>;
  findVersions(
    scope: Scope,
    visibility: IDailyLogVisibility,
    siteId: string,
    logDate: string,
  ): Promise<SiteDailyLog[]>;
  findPreviousSubmitted(
    scope: Scope,
    siteId: string,
    beforeDay: string,
  ): Promise<SiteDailyLog | null>;
  labour(scope: Scope, logIds: string[]): Promise<SiteDailyLogLabour[]>;
  equipment(scope: Scope, logId: string): Promise<SiteDailyLogEquipment[]>;
  visitors(scope: Scope, logId: string): Promise<SiteDailyLogVisitor[]>;
  attachments(
    scope: Scope,
    logId: string,
  ): Promise<IDailyLogAttachmentRecord[]>;
}
