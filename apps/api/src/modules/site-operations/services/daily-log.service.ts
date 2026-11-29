import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  contractRoleLabel,
  EContractSiteStatus,
  EContractStatus,
  EContractorContractRole,
  EDocumentCategory,
  EDocumentVisibility,
  EPartyType,
  ESiteDailyLogStatus,
  type CreateSiteDailyLogRequest,
  type IPaginatedResponse,
  type SiteDailyLog as SiteDailyLogResponse,
  type SiteDailyLogCalendar,
  type SiteDailyLogCopyForward,
  type SiteDailyLogDetail,
  type SiteDailyLogListQuery,
  type UpdateSiteDailyLogRequest,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import { toDateOnly } from '../../../common/dto/response-values';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { Contract } from '../../contract/entities/contract.entity';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { dayInTimeZone } from '../../delivery/services/milestone-workflow.rules';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import {
  toDailyLogDetail,
  toEquipmentLine,
  toLabourLine,
  toSiteDailyLogResponse,
} from '../dto/daily-log-response.dto';
import type { SiteDailyLog } from '../entities/site-daily-log.entity';
import {
  DAILY_LOG_READER,
  DAILY_LOG_UNIT_OF_WORK,
  type IDailyLogContext,
  type IDailyLogReader,
  type IDailyLogUnitOfWork,
} from '../interface/daily-log-persistence.interface';
import type { IDailyLogVisibility } from '../repositories/site-daily-log.repository';
import {
  MAX_ATTACHMENTS,
  assertLogDay,
  buildCalendar,
  calendarRange,
  cleanLines,
} from './daily-log.rules';

export interface DailyLogCaller {
  userId: string;
  companyId: string;
  contractId: string;
}

type Scope = IContractCompanyScope;

interface Actor {
  member: CompanyUser;
  party: ContractParty;
}

/** Who writes logs: the contractor's Project Lead or Site Supervisor. */
const AUTHOR_ROLES = [
  EContractorContractRole.CONTRACTOR_PROJECT_LEAD,
  EContractorContractRole.CONTRACTOR_SITE_SUPERVISOR,
] as const;

/** Work goes on while the contract is active, and in its defects period. */
const WRITABLE_STATUSES: readonly EContractStatus[] = [
  EContractStatus.ACTIVE,
  EContractStatus.DEFECTS_LIABILITY,
];

const ATTACHMENT_CATEGORIES: readonly string[] = [
  EDocumentCategory.CERTIFICATE,
  EDocumentCategory.CONTRACT,
  EDocumentCategory.REPORT,
  EDocumentCategory.OTHER,
];

/**
 * Daily site logs (decisions of 29 November 2026). The contractor's Project
 * Lead or Site Supervisor writes one log per site per day as a draft and
 * submits it; the client reads it, and sees the days with no submitted log.
 * A submitted log never changes: a correction is a new version, and the
 * version it replaces becomes superseded, kept on file.
 *
 * Access: Project workspace roles through `ContractAccessService.authorize`,
 * then the author's exact role on the awarded side inside the transaction.
 * Every change is one transaction with its activity entry.
 */
@Injectable()
export class DailyLogService {
  constructor(
    private readonly access: ContractAccessService,
    @Inject(DAILY_LOG_UNIT_OF_WORK)
    private readonly unitOfWork: IDailyLogUnitOfWork,
    @Inject(DAILY_LOG_READER) private readonly reader: IDailyLogReader,
  ) {}

  // --- Reads -------------------------------------------------------------------

  async list(
    caller: DailyLogCaller,
    query: SiteDailyLogListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<SiteDailyLogResponse>> {
    const { scope, visibility } = await this.authorizeReader(caller);
    const page = await this.reader.listLogs(
      scope,
      visibility,
      {
        contractSiteId: query.contractSiteId,
        status: query.status,
        fromDay: query.fromDay,
        toDay: query.toDay,
        includeSuperseded: query.includeSuperseded,
      },
      { skip: pageOffset(query), take: query.limit },
    );
    const labour = await this.reader.labour(
      scope,
      page.items.map(({ id }) => id),
    );
    return toPaginatedResponse(
      {
        items: page.items.map((log) => toSiteDailyLogResponse(log, labour)),
        total: page.total,
      },
      query,
    );
  }

  async get(
    caller: DailyLogCaller,
    logId: string,
  ): Promise<SiteDailyLogDetail> {
    const { scope, visibility } = await this.authorizeReader(caller);
    return this.detail(scope, visibility, logId);
  }

  async calendar(
    caller: DailyLogCaller,
    query: { fromDay: string; toDay: string; contractSiteId?: string },
  ): Promise<SiteDailyLogCalendar> {
    const { scope, visibility } = await this.authorizeReader(caller);
    const terms = await this.requireTerms(scope);
    const range = calendarRange(query);
    const today = dayInTimeZone(new Date(), terms.timezone);
    const sites = (await this.reader.activeSites(scope))
      .filter(({ id }) => !query.contractSiteId || id === query.contractSiteId)
      .map(({ id, createdAt }) => ({
        id,
        firstDay: dayInTimeZone(createdAt, terms.timezone),
      }));
    const logs = await this.reader.findForRange(
      scope,
      visibility,
      range.fromDay,
      range.toDay,
    );
    const days = buildCalendar({
      ...range,
      today,
      contract: terms,
      sites,
      logs: logs.map((log) => ({
        id: log.id,
        contractSiteId: log.contractSiteId,
        logDate: toDateOnly(log.logDate),
        status: log.status,
      })),
    });
    return {
      ...range,
      today,
      days,
      missingCount: days.filter(({ missing }) => missing).length,
    };
  }

  /** The previous submitted day's labour and equipment, to start from. */
  async copyForward(
    caller: DailyLogCaller,
    query: { contractSiteId: string; logDate: string },
  ): Promise<SiteDailyLogCopyForward> {
    const { scope } = await this.authorizeReader(caller);
    const previous = await this.reader.findPreviousSubmitted(
      scope,
      query.contractSiteId,
      query.logDate,
    );
    if (!previous)
      return { fromLogId: null, fromDay: null, labour: [], equipment: [] };
    const [labour, equipment] = await Promise.all([
      this.reader.labour(scope, [previous.id]),
      this.reader.equipment(scope, previous.id),
    ]);
    return {
      fromLogId: previous.id,
      fromDay: toDateOnly(previous.logDate),
      labour: labour.map(toLabourLine),
      equipment: equipment.map(toEquipmentLine),
    };
  }

  // --- Writes (contractor) --------------------------------------------------------

  async create(
    caller: DailyLogCaller,
    request: CreateSiteDailyLogRequest,
  ): Promise<SiteDailyLogDetail> {
    const scope = await this.authorizeProject(caller);
    const id = await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireAuthor(
        context,
        scope,
        caller,
        'write a daily log',
      );
      // Update lock: one log per site and day, taken one at a time.
      const contract = await this.lockContract(context, scope, actor, 'update');
      const site = await context.sites.findForShare(
        scope,
        request.contractSiteId,
      );
      if (!site)
        throw new BadRequestException('Choose a site of this contract.');
      if (site.status !== EContractSiteStatus.ACTIVE) {
        throw new ConflictException(
          'Daily logs can only be written for an active site.',
        );
      }
      assertLogDay(request.logDate, termsOf(contract));
      if (
        (await context.logs.findCurrentForDay(scope, site.id, request.logDate))
          .length
      ) {
        throw new ConflictException(
          'This site already has a log for that day; open it, or correct it once submitted.',
        );
      }
      const lines = cleanLines(request);
      const attachments = await this.resolveAttachments(
        context,
        scope,
        actor,
        request.attachments ?? [],
      );
      const log = await context.logs.append(scope, {
        contractSiteId: site.id,
        contractPartyId: actor.party.id,
        logDate: request.logDate,
        status: ESiteDailyLogStatus.DRAFT,
        version: 1,
        supersedesLogId: null,
        correctionReason: null,
        weatherCondition: request.weatherCondition,
        temperatureCelsius: request.temperatureCelsius ?? null,
        weatherDelayMinutes: request.weatherDelayMinutes ?? 0,
        delayMinutes: request.delayMinutes ?? 0,
        delayCause: request.delayCause?.trim() || null,
        workPerformed: request.workPerformed.trim(),
        workPlannedNext: request.workPlannedNext?.trim() || null,
        issuesAndDelays: request.issuesAndDelays?.trim() || null,
        createdById: actor.member.id,
        submittedAt: null,
        submittedById: null,
      });
      await this.writeLines(context, scope, log.id, lines, attachments);
      await this.record(context, scope, actor, log, {
        action: 'site_log.created',
        summary: `Started the daily log for ${toDateOnly(log.logDate)} at site ${site.name}.`,
      });
      return log.id;
    });
    return this.detail(scope, await this.visibilityFor(scope), id);
  }

  async update(
    caller: DailyLogCaller,
    logId: string,
    request: UpdateSiteDailyLogRequest,
  ): Promise<SiteDailyLogDetail> {
    const scope = await this.authorizeProject(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireAuthor(
        context,
        scope,
        caller,
        'change a daily log',
      );
      await this.lockContract(context, scope, actor, 'share');
      const log = await this.lockOwnDraft(context, scope, actor, logId);
      const changes: Partial<SiteDailyLog> = {};
      if (request.weatherCondition !== undefined)
        changes.weatherCondition = request.weatherCondition;
      if (request.temperatureCelsius !== undefined)
        changes.temperatureCelsius = request.temperatureCelsius;
      if (request.weatherDelayMinutes !== undefined)
        changes.weatherDelayMinutes = request.weatherDelayMinutes;
      if (request.delayMinutes !== undefined)
        changes.delayMinutes = request.delayMinutes;
      if (request.delayCause !== undefined)
        changes.delayCause = request.delayCause?.trim() || null;
      if (request.workPerformed !== undefined)
        changes.workPerformed = request.workPerformed.trim();
      if (request.workPlannedNext !== undefined) {
        changes.workPlannedNext = request.workPlannedNext?.trim() || null;
      }
      if (request.issuesAndDelays !== undefined) {
        changes.issuesAndDelays = request.issuesAndDelays?.trim() || null;
      }
      const lines = cleanLines(request);
      const attachments = request.attachments
        ? await this.resolveAttachments(
            context,
            scope,
            actor,
            request.attachments,
          )
        : undefined;
      const updated = Object.keys(changes).length
        ? await context.logs.update(scope, log.id, changes)
        : log;
      await this.writeLines(context, scope, log.id, lines, attachments);
      await this.record(context, scope, actor, updated, {
        action: 'site_log.updated',
        summary: `Changed the draft daily log for ${toDateOnly(updated.logDate)}.`,
        changes: {
          before: Object.fromEntries(
            Object.keys(changes).map((k) => [
              k,
              log[k as keyof SiteDailyLog] ?? null,
            ]),
          ),
          after: changes as Record<string, unknown>,
        },
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), logId);
  }

  /**
   * Submits a draft. A correction supersedes the version it corrects, which
   * stays on file; the database lets a submitted log change in no other way.
   */
  async submit(
    caller: DailyLogCaller,
    logId: string,
  ): Promise<SiteDailyLogDetail> {
    const scope = await this.authorizeProject(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireAuthor(
        context,
        scope,
        caller,
        'submit a daily log',
      );
      await this.lockContract(context, scope, actor, 'share');
      const log = await this.lockOwnDraft(context, scope, actor, logId);
      const now = new Date();
      let previous: SiteDailyLog | null = null;
      if (log.supersedesLogId) {
        previous = await context.logs.findForUpdate(scope, log.supersedesLogId);
        if (previous?.status !== ESiteDailyLogStatus.SUBMITTED) {
          throw new ConflictException(
            'The version this corrects is no longer the current one.',
          );
        }
        await context.logs.update(scope, previous.id, {
          status: ESiteDailyLogStatus.SUPERSEDED,
        });
      }
      const updated = await context.logs.update(scope, log.id, {
        status: ESiteDailyLogStatus.SUBMITTED,
        submittedAt: now,
        submittedById: actor.member.id,
      });
      await this.record(context, scope, actor, updated, {
        action: previous ? 'site_log.corrected' : 'site_log.submitted',
        summary: previous
          ? `Submitted version ${updated.version} of the daily log for ${toDateOnly(updated.logDate)}, correcting version ${previous.version}.`
          : `Submitted the daily log for ${toDateOnly(updated.logDate)}.`,
        reason: updated.correctionReason ?? undefined,
        changes: {
          before: { status: log.status },
          after: { status: updated.status },
        },
        metadata: previous ? { supersededLogId: previous.id } : undefined,
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), logId);
  }

  /** Discards a draft: it was never a record. */
  async discard(caller: DailyLogCaller, logId: string): Promise<void> {
    const scope = await this.authorizeProject(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireAuthor(
        context,
        scope,
        caller,
        'discard a daily log',
      );
      await this.lockContract(context, scope, actor, 'share');
      const log = await this.lockOwnDraft(context, scope, actor, logId);
      await context.logs.delete(scope, log.id);
      await this.record(context, scope, actor, log, {
        action: 'site_log.draft_discarded',
        summary: `Discarded a draft daily log for ${toDateOnly(log.logDate)}.`,
      });
    });
  }

  /**
   * Starts a corrected version of a submitted log: a draft copy, with its
   * lines, that supersedes the original once submitted.
   */
  async startCorrection(
    caller: DailyLogCaller,
    logId: string,
    reason: string,
  ): Promise<SiteDailyLogDetail> {
    const scope = await this.authorizeProject(caller);
    const why = reason.trim();
    if (!why)
      throw new BadRequestException('Say why the log needs correcting.');
    const id = await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireAuthor(
        context,
        scope,
        caller,
        'correct a daily log',
      );
      await this.lockContract(context, scope, actor, 'update');
      const source = await context.logs.findForUpdate(scope, logId);
      if (!source || source.contractPartyId !== actor.party.id) {
        throw new NotFoundException('Daily log was not found.');
      }
      if (source.status !== ESiteDailyLogStatus.SUBMITTED) {
        throw new ConflictException(
          'Only the current submitted version of a log can be corrected.',
        );
      }
      if (await context.logs.findOpenCorrection(scope, source.id)) {
        throw new ConflictException(
          'A correction of this log is already being written.',
        );
      }
      const [labour, equipment, visitors, attachments] = await Promise.all([
        context.labour.listForLog(scope, source.id),
        context.equipment.listForLog(scope, source.id),
        context.visitors.listForLog(scope, source.id),
        context.attachments.listForLog(scope, source.id),
      ]);
      const correction = await context.logs.append(scope, {
        contractSiteId: source.contractSiteId,
        contractPartyId: source.contractPartyId,
        logDate: toDateOnly(source.logDate),
        status: ESiteDailyLogStatus.DRAFT,
        version: source.version + 1,
        supersedesLogId: source.id,
        correctionReason: why,
        weatherCondition: source.weatherCondition,
        temperatureCelsius: source.temperatureCelsius,
        weatherDelayMinutes: source.weatherDelayMinutes,
        delayMinutes: source.delayMinutes,
        delayCause: source.delayCause,
        workPerformed: source.workPerformed,
        workPlannedNext: source.workPlannedNext,
        issuesAndDelays: source.issuesAndDelays,
        createdById: actor.member.id,
        submittedAt: null,
        submittedById: null,
      });
      await this.writeLines(
        context,
        scope,
        correction.id,
        {
          labour: labour.map(toLabourLine),
          equipment: equipment.map(toEquipmentLine),
          visitors: visitors.map(
            ({
              firstName,
              lastName,
              organization,
              purpose,
              timeIn,
              timeOut,
            }) => ({
              firstName,
              lastName,
              organization,
              purpose,
              timeIn: timeIn.slice(0, 5),
              timeOut: timeOut ? timeOut.slice(0, 5) : null,
            }),
          ),
        },
        attachments.map(({ documentId, documentVersionId, caption }) => ({
          documentId,
          documentVersionId,
          caption,
        })),
      );
      await this.record(context, scope, actor, correction, {
        action: 'site_log.correction_started',
        summary: `Started correcting the daily log for ${toDateOnly(correction.logDate)} (version ${correction.version}).`,
        reason: why,
        metadata: { correctsLogId: source.id },
      });
      return correction.id;
    });
    return this.detail(scope, await this.visibilityFor(scope), id);
  }

  // --- Helpers --------------------------------------------------------------------

  private async authorizeProject(caller: DailyLogCaller): Promise<Scope> {
    const scope = await this.access.authorize(
      caller.userId,
      caller.companyId,
      caller.contractId,
      'project',
    );
    return { contractId: scope.contractId, companyId: scope.companyId };
  }

  private async authorizeReader(caller: DailyLogCaller) {
    const scope = await this.authorizeProject(caller);
    return { scope, visibility: await this.visibilityFor(scope) };
  }

  private async visibilityFor(scope: Scope): Promise<IDailyLogVisibility> {
    return { viewerPartyId: await this.reader.ownPartyId(scope) };
  }

  private async requireTerms(scope: Scope) {
    const terms = await this.reader.contractTerms(scope);
    if (!terms) throw new NotFoundException('Contract was not found.');
    return terms;
  }

  /** The contractor's Project Lead or Site Supervisor, checked in the transaction. */
  private async requireAuthor(
    context: IDailyLogContext,
    scope: Scope,
    caller: DailyLogCaller,
    what: string,
  ): Promise<Actor> {
    const member = await context.memberships.findActiveForUpdate(
      scope,
      caller.userId,
    );
    if (!member)
      throw new ForbiddenException('Active company membership is required.');
    const party = await context.parties.findOwnForShare(scope);
    if (!party) throw new NotFoundException('Contract was not found.');
    let holds = false;
    if (party.partyType === EPartyType.AWARDED) {
      for (const role of AUTHOR_ROLES) {
        if (
          await context.roleAssignments.hasActiveRoleForShare(
            scope,
            member.id,
            party.id,
            role,
          )
        ) {
          holds = true;
          break;
        }
      }
    }
    if (!holds) {
      const contract = await context.contracts.findActiveForLock(
        scope,
        member.id,
        'share',
      );
      const sub = Boolean(contract?.parentContractId);
      throw new ForbiddenException(
        `Only the ${contractRoleLabel(AUTHOR_ROLES[0], sub)} or ${contractRoleLabel(AUTHOR_ROLES[1], sub)} can ${what}.`,
      );
    }
    return { member, party };
  }

  private async lockContract(
    context: IDailyLogContext,
    scope: Scope,
    actor: Actor,
    mode: 'share' | 'update',
  ): Promise<Contract> {
    const contract = await context.contracts.findActiveForLock(
      scope,
      actor.member.id,
      mode,
    );
    if (!contract) {
      throw new ConflictException(
        'This contract is archived; its daily logs can’t change.',
      );
    }
    if (!WRITABLE_STATUSES.includes(contract.status)) {
      throw new ConflictException(
        `Daily logs can be written while the contract is active or in its defects liability period; it is ${contract.status.replace(/_/g, ' ')}.`,
      );
    }
    return contract;
  }

  /** The author's own draft, locked. Another party's log is "not found". */
  private async lockOwnDraft(
    context: IDailyLogContext,
    scope: Scope,
    actor: Actor,
    logId: string,
  ): Promise<SiteDailyLog> {
    const log = await context.logs.findForUpdate(scope, logId);
    if (!log || log.contractPartyId !== actor.party.id) {
      throw new NotFoundException('Daily log was not found.');
    }
    if (log.status !== ESiteDailyLogStatus.DRAFT) {
      throw new ConflictException(
        'A submitted daily log can’t change; start a correction instead.',
      );
    }
    return log;
  }

  private async writeLines(
    context: IDailyLogContext,
    scope: Scope,
    logId: string,
    lines: ReturnType<typeof cleanLines>,
    attachments?: Array<{
      documentId: string;
      documentVersionId: string;
      caption: string | null;
    }>,
  ): Promise<void> {
    if (lines.labour) await context.labour.replace(scope, logId, lines.labour);
    if (lines.equipment)
      await context.equipment.replace(scope, logId, lines.equipment);
    if (lines.visitors)
      await context.visitors.replace(scope, logId, lines.visitors);
    if (attachments) {
      await context.attachments.replace(
        scope,
        logId,
        attachments.map((row, index) => ({ ...row, position: index + 1 })),
      );
    }
  }

  /** Photos and documents the contractor uploaded and shared with all parties. */
  private async resolveAttachments(
    context: IDailyLogContext,
    scope: Scope,
    actor: Actor,
    references: ReadonlyArray<{ documentId: string; caption?: string | null }>,
  ) {
    const ids = references.map(({ documentId }) => documentId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Each document can be attached once.');
    }
    if (ids.length > MAX_ATTACHMENTS) {
      throw new BadRequestException(
        `A daily log can have at most ${MAX_ATTACHMENTS} attachments.`,
      );
    }
    if (!ids.length) return [];
    const candidates = new Map(
      (await context.documents.findEvidenceCandidates(scope, ids)).map((c) => [
        c.documentId,
        c,
      ]),
    );
    return references.map((reference) => {
      const candidate = candidates.get(reference.documentId);
      if (!candidate || candidate.ownerCompanyId !== actor.member.companyId) {
        throw new BadRequestException(
          'Attachments must be documents your company uploaded to this contract.',
        );
      }
      if (candidate.visibility !== EDocumentVisibility.PUBLIC) {
        throw new BadRequestException(
          `“${candidate.title}” is visible to your company only; share it with all parties so the client can read the log.`,
        );
      }
      if (!ATTACHMENT_CATEGORIES.includes(candidate.category)) {
        throw new BadRequestException(
          `“${candidate.title}” belongs to another workspace.`,
        );
      }
      if (!candidate.currentVersionId) {
        throw new BadRequestException(
          `“${candidate.title}” has no finished upload yet.`,
        );
      }
      return {
        documentId: candidate.documentId,
        documentVersionId: candidate.currentVersionId,
        caption: reference.caption?.trim() || null,
      };
    });
  }

  private async detail(
    scope: Scope,
    visibility: IDailyLogVisibility,
    logId: string,
  ): Promise<SiteDailyLogDetail> {
    const log = await this.reader.findLog(scope, visibility, logId);
    if (!log) throw new NotFoundException('Daily log was not found.');
    const [labour, equipment, visitors, attachments, versions] =
      await Promise.all([
        this.reader.labour(scope, [log.id]),
        this.reader.equipment(scope, log.id),
        this.reader.visitors(scope, log.id),
        this.reader.attachments(scope, log.id),
        this.reader.findVersions(
          scope,
          visibility,
          log.contractSiteId,
          toDateOnly(log.logDate),
        ),
      ]);
    return toDailyLogDetail(log, {
      labour,
      equipment,
      visitors,
      attachments,
      versions,
    });
  }

  private record(
    context: IDailyLogContext,
    scope: Scope,
    actor: Actor,
    log: SiteDailyLog,
    entry: Pick<ActivityEntryInput, 'action' | 'summary'> &
      Partial<Pick<ActivityEntryInput, 'reason' | 'changes' | 'metadata'>>,
  ): Promise<void> {
    return context.activity.record(scope, {
      ...entry,
      entityType: 'site_daily_log',
      entityId: log.id,
      contractId: scope.contractId,
      companyId: actor.member.companyId,
      actorUserId: actor.member.id,
      workspace: 'project',
      occurredAt: new Date(),
    });
  }
}

/** The contract's days, as the log rules read them. */
function termsOf(contract: Contract) {
  return {
    startDate: toDateOnly(contract.startDate),
    endDate: toDateOnly(contract.revisedEndDate ?? contract.endDate),
    today: dayInTimeZone(new Date(), contract.timezone),
  };
}
