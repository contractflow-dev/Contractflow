import type {
  DateOnlyString,
  IntegerString,
  TimestampString,
} from "../../../common/interfaces/workspace-values.interface.js";
import type { MinorAmount } from "../../../common/money/minor-amount.js";
import type { ECurrencyCode } from "../../identity/enums/identity.enum.js";
import type {
  EEquipmentCondition,
  ESiteDailyLogStatus,
  ETransactionType,
  EWeatherCondition,
} from "../enums/site-operations.enum.js";

// `GET /contract/sites` returns `ContractSite` (contract-site-api.interface).

/**
 * `GET /contract/daily-logs`: one day's log for one site, written by the
 * contractor (Project Lead or Site Supervisor). A draft is visible to the
 * contractor only; a submitted log is a fixed record the client reads. A
 * correction is a new version; the version it replaces becomes superseded.
 */
export interface SiteDailyLog {
  id: string;
  contractId: string;
  contractSiteId: string;
  contractPartyId: string;
  logDate: DateOnlyString;
  status: ESiteDailyLogStatus;
  /** 1 for the first log of the day, then one more per correction. */
  version: number;
  /** The version this one corrects, if any. */
  supersedesLogId: string | null;
  /** Why this version corrects the previous one. */
  correctionReason: string | null;
  weatherCondition: EWeatherCondition;
  temperatureCelsius: number | null;
  weatherDelayMinutes: number;
  /** Other lost time, and its cause. */
  delayMinutes: number;
  delayCause: string | null;
  workPerformed: string;
  workPlannedNext: string | null;
  issuesAndDelays: string | null;
  /** Totals of the lines, for lists. */
  workerCount: number;
  labourMinutes: number;
  createdById: string;
  submittedAt: TimestampString | null;
  submittedById: string | null;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}

export interface SiteDailyLogLabourLine {
  trade: string;
  workerCount: number;
  minutesWorked: number;
  remarks: string | null;
}

export interface SiteDailyLogEquipmentLine {
  equipmentName: string;
  equipmentTag: string | null;
  quantity: number;
  minutesOperated: number;
  minutesIdle: number;
  condition: EEquipmentCondition;
  remarks: string | null;
}

export interface SiteDailyLogVisitorLine {
  firstName: string;
  lastName: string;
  organization: string | null;
  purpose: string | null;
  /** Time of day on the log date, `HH:MM`. */
  timeIn: string;
  timeOut: string | null;
}

/** A photo or document attached to a log, at the version attached. */
export interface SiteDailyLogAttachment {
  id: string;
  documentId: string;
  documentVersionId: string;
  caption: string | null;
  title: string;
  fileName: string;
  versionNumber: number;
}

/** `GET /contract/daily-logs/:id`: the log with its lines and versions. */
export interface SiteDailyLogDetail extends SiteDailyLog {
  labour: SiteDailyLogLabourLine[];
  equipment: SiteDailyLogEquipmentLine[];
  visitors: SiteDailyLogVisitorLine[];
  attachments: SiteDailyLogAttachment[];
  /** Every version of the day's log, oldest first, this one included. */
  versions: Array<
    Pick<
      SiteDailyLog,
      "id" | "version" | "status" | "submittedAt" | "correctionReason"
    >
  >;
}

/** A document to attach: one the contractor uploaded to the contract. */
export interface SiteDailyLogAttachmentReference {
  documentId: string;
  caption?: string | null;
}

/** `POST /contract/daily-logs`: a draft for one site and day. */
export interface CreateSiteDailyLogRequest {
  contractSiteId: string;
  logDate: DateOnlyString;
  weatherCondition: EWeatherCondition;
  temperatureCelsius?: number | null;
  weatherDelayMinutes?: number;
  delayMinutes?: number;
  delayCause?: string | null;
  workPerformed: string;
  workPlannedNext?: string | null;
  issuesAndDelays?: string | null;
  labour?: SiteDailyLogLabourLine[];
  equipment?: SiteDailyLogEquipmentLine[];
  visitors?: SiteDailyLogVisitorLine[];
  attachments?: SiteDailyLogAttachmentReference[];
}

/** `PATCH /contract/daily-logs/:id`: a draft. Lists sent replace the current ones. */
export type UpdateSiteDailyLogRequest = Partial<
  Omit<CreateSiteDailyLogRequest, "contractSiteId" | "logDate">
>;

/** `POST /contract/daily-logs/:id/corrections`: starts a corrected version. */
export interface CorrectSiteDailyLogRequest {
  reason: string;
}

/** `GET /contract/daily-logs` filters. */
export interface SiteDailyLogListQuery {
  contractSiteId?: string;
  status?: ESiteDailyLogStatus;
  fromDay?: DateOnlyString;
  toDay?: DateOnlyString;
  /** Superseded versions are left out unless asked for. */
  includeSuperseded?: boolean;
}

/** One site's day on the calendar. */
export interface SiteDailyLogCalendarDay {
  logDate: DateOnlyString;
  contractSiteId: string;
  /** The current log (submitted, or the contractor's own draft), if any. */
  logId: string | null;
  status: ESiteDailyLogStatus | null;
  /** No submitted log for a day that has passed or is today. */
  missing: boolean;
}

/** `GET /contract/daily-logs/calendar`: days in a range, per active site. */
export interface SiteDailyLogCalendar {
  fromDay: DateOnlyString;
  toDay: DateOnlyString;
  /** The contract's today, in its time zone. */
  today: DateOnlyString;
  days: SiteDailyLogCalendarDay[];
  missingCount: number;
}

/** `GET /contract/daily-logs/copy-forward`: the previous submitted day's lines. */
export interface SiteDailyLogCopyForward {
  fromLogId: string | null;
  fromDay: DateOnlyString | null;
  labour: SiteDailyLogLabourLine[];
  equipment: SiteDailyLogEquipmentLine[];
}

/** `GET /contract/inventory-items`, Project workspace. */
export interface InventoryItem {
  id: string;
  contractId: string;
  contractSiteId: string;
  contractPartyId: string;
  itemCode: string;
  name: string;
  category: string;
  unitOfMeasure: string;
  /** Thousandths of `unitOfMeasure`. */
  quantityOnHandMilli: IntegerString;
  reorderLevelMilli: IntegerString;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}

/** `GET /contract/inventory-transactions`, Project workspace. */
export interface InventoryTransaction {
  id: string;
  contractId: string;
  inventoryItemId: string;
  siteDailyLogId: string | null;
  transactionType: ETransactionType;
  /** Thousandths of the item unit of measure. */
  quantityMilli: IntegerString;
  unitCostMinor: MinorAmount;
  currencyCode: ECurrencyCode;
  referenceNumber: string;
  counterPartyName: string;
  transactionAt: TimestampString;
  performedById: string;
  remarks: string;
  createdAt: TimestampString;
  updatedAt: TimestampString;
}
