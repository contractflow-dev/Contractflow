import type {
  SiteDailyLog as SiteDailyLogResponse,
  SiteDailyLogDetail,
  SiteDailyLogEquipmentLine,
  SiteDailyLogLabourLine,
  SiteDailyLogVisitorLine,
} from '@contractflow/contracts-schema';
import {
  toDateOnly,
  toNullableTimestamp,
  toTimestamp,
} from '../../../common/dto/response-values';
import type {
  SiteDailyLogEquipment,
  SiteDailyLogLabour,
  SiteDailyLogVisitor,
} from '../entities/site-daily-log-lines.entity';
import type { SiteDailyLog } from '../entities/site-daily-log.entity';
import type { IDailyLogAttachmentRecord } from '../repositories/site-daily-log-lines.repositories';

export function toLabourLine(line: SiteDailyLogLabour): SiteDailyLogLabourLine {
  return {
    trade: line.trade,
    workerCount: line.workerCount,
    minutesWorked: line.minutesWorked,
    remarks: line.remarks ?? null,
  };
}

export function toEquipmentLine(
  line: SiteDailyLogEquipment,
): SiteDailyLogEquipmentLine {
  return {
    equipmentName: line.equipmentName,
    equipmentTag: line.equipmentTag ?? null,
    quantity: line.quantity,
    minutesOperated: line.minutesOperated,
    minutesIdle: line.minutesIdle,
    condition: line.condition,
    remarks: line.remarks ?? null,
  };
}

export function toVisitorLine(
  line: SiteDailyLogVisitor,
): SiteDailyLogVisitorLine {
  return {
    firstName: line.firstName,
    lastName: line.lastName,
    organization: line.organization ?? null,
    purpose: line.purpose ?? null,
    timeIn: String(line.timeIn).slice(0, 5),
    timeOut: line.timeOut ? String(line.timeOut).slice(0, 5) : null,
  };
}

/** A log, with its labour totals from the given lines. */
export function toSiteDailyLogResponse(
  log: SiteDailyLog,
  labour: readonly SiteDailyLogLabour[],
): SiteDailyLogResponse {
  const own = labour.filter(({ siteDailyLogId }) => siteDailyLogId === log.id);
  return {
    id: log.id,
    contractId: log.contractId,
    contractSiteId: log.contractSiteId,
    contractPartyId: log.contractPartyId,
    logDate: toDateOnly(log.logDate),
    status: log.status,
    version: log.version,
    supersedesLogId: log.supersedesLogId ?? null,
    correctionReason: log.correctionReason ?? null,
    weatherCondition: log.weatherCondition,
    temperatureCelsius: log.temperatureCelsius ?? null,
    weatherDelayMinutes: log.weatherDelayMinutes,
    delayMinutes: log.delayMinutes,
    delayCause: log.delayCause ?? null,
    workPerformed: log.workPerformed,
    workPlannedNext: log.workPlannedNext ?? null,
    issuesAndDelays: log.issuesAndDelays ?? null,
    workerCount: own.reduce((total, line) => total + line.workerCount, 0),
    labourMinutes: own.reduce(
      (total, line) => total + line.workerCount * line.minutesWorked,
      0,
    ),
    createdById: log.createdById,
    submittedAt: toNullableTimestamp(log.submittedAt),
    submittedById: log.submittedById ?? null,
    createdAt: toTimestamp(log.createdAt),
    updatedAt: toTimestamp(log.updatedAt),
  };
}

export function toDailyLogDetail(
  log: SiteDailyLog,
  parts: {
    labour: SiteDailyLogLabour[];
    equipment: SiteDailyLogEquipment[];
    visitors: SiteDailyLogVisitor[];
    attachments: IDailyLogAttachmentRecord[];
    versions: SiteDailyLog[];
  },
): SiteDailyLogDetail {
  return {
    ...toSiteDailyLogResponse(log, parts.labour),
    labour: parts.labour.map(toLabourLine),
    equipment: parts.equipment.map(toEquipmentLine),
    visitors: parts.visitors.map(toVisitorLine),
    attachments: parts.attachments.map((attachment) => ({
      id: attachment.id,
      documentId: attachment.documentId,
      documentVersionId: attachment.documentVersionId,
      caption: attachment.caption ?? null,
      title: attachment.title,
      fileName: attachment.fileName,
      versionNumber: attachment.versionNumber,
    })),
    versions: parts.versions.map((version) => ({
      id: version.id,
      version: version.version,
      status: version.status,
      submittedAt: toNullableTimestamp(version.submittedAt),
      correctionReason: version.correctionReason ?? null,
    })),
  };
}
