import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EClientContractRole,
  EContractSiteStatus,
  EContractStatus,
  EHseActionStatus,
  EHseIncidentStatus,
  EPartyType,
  type ContractRole,
  type HseAssignee,
  type HseCorrectiveAction as HseCorrectiveActionResponse,
  type HseCorrectiveActionListQuery,
  type HseIncident as HseIncidentResponse,
  type HseIncidentDetail,
  type HseIncidentListQuery,
  type HseIncidentPersonInput,
  type HseSite,
  type HseSummary,
  type IPaginatedResponse,
  type RaiseHseCorrectiveActionRequest,
  type ReportHseIncidentRequest,
  type UpdateHseIncidentRequest,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { dayInTimeZone } from '../../delivery/services/milestone-workflow.rules';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import {
  toHseCorrectiveActionResponse,
  toHseIncidentPerson,
  toHseIncidentResponse,
} from '../dto/incident-response.dto';
import type { HseCorrectiveAction } from '../entities/hse-corrective-action.entity';
import type { HseIncident } from '../entities/hse-incident.entity';
import {
  INCIDENT_READER,
  INCIDENT_UNIT_OF_WORK,
  type IIncidentContext,
  type IIncidentReader,
  type IIncidentUnitOfWork,
} from '../interface/incident-persistence.interface';
import {
  HSE_ROLES,
  REPORTER_ROLES,
  assertClosable,
  assertInvestigable,
  assertOccurredAt,
  assertSubmittable,
  incidentReference,
  isActionOverdue,
  requireText,
} from './incident.rules';

export interface IncidentCaller {
  userId: string;
  companyId: string;
  contractId: string;
}

type Scope = IContractCompanyScope;

interface Actor {
  member: CompanyUser;
  party: ContractParty;
}

/** Incidents happen on live contracts: active, suspended or in defects liability. */
const REPORTING_STATUSES: readonly EContractStatus[] = [
  EContractStatus.ACTIVE,
  EContractStatus.SUSPENDED,
  EContractStatus.DEFECTS_LIABILITY,
];

const HSE_MANAGER: readonly ContractRole[] = [EClientContractRole.HSE_MANAGER];

/**
 * HSE incidents and corrective actions (decisions of 30 November 2026).
 * HSE roles and the contract's site staff report incidents. The contractor's
 * HSE Officer or Manager investigates: records the root cause, the people
 * involved and the authority's notification, raises corrective actions and
 * completes them, then submits the incident for closure. The client's HSE
 * Manager verifies each completed action (or sends it back) and closes the
 * incident, or returns it to the investigation. A notifiable incident can't
 * close before its report to the authority is recorded. The people involved
 * are returned to HSE roles only.
 *
 * Access: HSE workspace roles read everything; Project (site) roles read
 * incidents without their people. Writes check the exact role and side
 * inside the transaction.
 */
@Injectable()
export class IncidentService {
  constructor(
    private readonly access: ContractAccessService,
    @Inject(INCIDENT_UNIT_OF_WORK)
    private readonly unitOfWork: IIncidentUnitOfWork,
    @Inject(INCIDENT_READER) private readonly reader: IIncidentReader,
  ) {}

  // --- Reads -------------------------------------------------------------------

  async list(
    caller: IncidentCaller,
    query: HseIncidentListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<HseIncidentResponse>> {
    const { scope } = await this.authorizeReader(caller);
    const page = await this.reader.listIncidents(
      scope,
      {
        status: query.status,
        severity: query.severity,
        contractSiteId: query.contractSiteId,
        search: query.search,
      },
      { skip: pageOffset(query), take: query.limit },
    );
    return toPaginatedResponse(
      {
        items: await this.incidentResponses(scope, page.items),
        total: page.total,
      },
      query,
    );
  }

  async get(
    caller: IncidentCaller,
    incidentId: string,
  ): Promise<HseIncidentDetail> {
    const { scope, hse } = await this.authorizeReader(caller);
    return this.detail(scope, hse, incidentId);
  }

  async summary(caller: IncidentCaller): Promise<HseSummary> {
    const scope = await this.authorizeHse(caller);
    const [incidents, actions, today] = await Promise.all([
      this.reader.allIncidents(scope),
      this.reader.allActions(scope),
      this.today(scope),
    ]);
    const open = incidents.filter(
      ({ status }) => status !== EHseIncidentStatus.CLOSED,
    );
    return {
      openIncidents: open.length,
      awaitingClosure: incidents.filter(
        ({ status }) => status === EHseIncidentStatus.AWAITING_CLOSURE,
      ).length,
      notifiablePending: open.filter(
        ({ isNotifiable, authorityNotifiedAt }) =>
          isNotifiable && !authorityNotifiedAt,
      ).length,
      openActions: actions.filter(
        ({ status }) =>
          status === EHseActionStatus.OPEN ||
          status === EHseActionStatus.COMPLETED,
      ).length,
      overdueActions: actions.filter((action) => isActionOverdue(action, today))
        .length,
      lostTimeDays: incidents.reduce(
        (total, { lostTimeDays }) => total + lostTimeDays,
        0,
      ),
    };
  }

  async listActions(
    caller: IncidentCaller,
    query: HseCorrectiveActionListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<HseCorrectiveActionResponse>> {
    const scope = await this.authorizeHse(caller);
    const today = await this.today(scope);
    const page = await this.reader.listActions(
      scope,
      { status: query.status, overdue: query.overdue, today },
      { skip: pageOffset(query), take: query.limit },
    );
    return toPaginatedResponse(
      {
        items: await this.actionResponses(scope, page.items, today),
        total: page.total,
      },
      query,
    );
  }

  async getAction(
    caller: IncidentCaller,
    actionId: string,
  ): Promise<HseCorrectiveActionResponse> {
    const scope = await this.authorizeHse(caller);
    const action = await this.reader.findAction(scope, actionId);
    if (!action)
      throw new NotFoundException('Corrective action was not found.');
    const [response] = await this.actionResponses(
      scope,
      [action],
      await this.today(scope),
    );
    return response;
  }

  /** The sites an incident can be reported on: HSE roles and site staff. */
  async sites(caller: IncidentCaller): Promise<HseSite[]> {
    const { scope } = await this.authorizeReader(caller);
    return this.reader.openSites(scope);
  }

  /** The contractor's members, to give corrective actions to. */
  async assignees(caller: IncidentCaller): Promise<HseAssignee[]> {
    const scope = await this.authorizeHse(caller);
    const partyId = await this.reader.awardedPartyId(scope);
    return partyId ? this.reader.partyMembers(scope, partyId) : [];
  }

  // --- Reporting ---------------------------------------------------------------

  async report(
    caller: IncidentCaller,
    request: ReportHseIncidentRequest,
  ): Promise<HseIncidentDetail> {
    const { scope, hse } = await this.authorizeReader(caller);
    const occurredAt = new Date(request.occurredAt);
    assertOccurredAt(occurredAt, new Date());
    const id = await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        null,
        REPORTER_ROLES,
        'Only HSE roles and site staff can report an incident.',
      );
      const contract = await this.lockContract(context, scope, actor, 'update');
      const site = await context.sites.findForShare(
        scope,
        request.contractSiteId,
      );
      if (!site)
        throw new BadRequestException('Choose one of this contract’s sites.');
      if (site.status === EContractSiteStatus.CLOSED)
        throw new BadRequestException(`${site.name} is closed.`);
      const sequence = await context.incidents.nextSequence(scope);
      const now = new Date();
      const incident = await context.incidents.append(scope, {
        contractSiteId: site.id,
        sequence,
        referenceNumber: incidentReference(sequence),
        incidentType: request.incidentType,
        severity: request.severity,
        status: EHseIncidentStatus.REPORTED,
        occurredAt,
        locationDetail: request.locationDetail.trim(),
        description: request.description.trim(),
        immediateActionTaken: request.immediateActionTaken.trim(),
        rootCause: null,
        investigationSummary: null,
        lostTimeDays: 0,
        estimatedCostMinor: null,
        currencyCode: contract.currencyCode,
        isNotifiable: Boolean(request.isNotifiable),
        authorityNotifiedAt: null,
        authorityName: null,
        authorityReference: null,
        reportedAt: now,
        reportedById: actor.member.id,
        reportedByPartyId: actor.party.id,
      });
      await this.log(context, scope, actor, 'incident', incident.id, {
        action: 'incident.reported',
        summary: `Reported incident ${incident.referenceNumber} at ${site.name}.`,
        metadata: {
          severity: incident.severity,
          incidentType: incident.incidentType,
          isNotifiable: incident.isNotifiable,
        },
      });
      return incident.id;
    });
    return this.detail(scope, hse, id);
  }

  // --- The contractor's HSE role -----------------------------------------------

  async startInvestigation(
    caller: IncidentCaller,
    incidentId: string,
  ): Promise<HseIncidentDetail> {
    return this.contractorStep(
      caller,
      incidentId,
      async (context, scope, actor, incident) => {
        if (incident.status !== EHseIncidentStatus.REPORTED) {
          throw new ConflictException('The investigation has already started.');
        }
        await context.incidents.update(scope, incident.id, {
          status: EHseIncidentStatus.UNDER_INVESTIGATION,
          investigationStartedAt: new Date(),
          investigatedById: actor.member.id,
        });
        await this.log(context, scope, actor, 'incident', incident.id, {
          action: 'incident.investigation_started',
          summary: `Started investigating incident ${incident.referenceNumber}.`,
          changes: {
            before: { status: incident.status },
            after: { status: EHseIncidentStatus.UNDER_INVESTIGATION },
          },
        });
      },
    );
  }

  async update(
    caller: IncidentCaller,
    incidentId: string,
    request: UpdateHseIncidentRequest,
  ): Promise<HseIncidentDetail> {
    return this.contractorStep(
      caller,
      incidentId,
      async (context, scope, actor, incident) => {
        this.requireInvestigating(incident);
        const changes: Partial<HseIncident> = {};
        const text = (value: string | null | undefined) =>
          value === undefined ? undefined : value?.trim() || null;
        if (request.incidentType) changes.incidentType = request.incidentType;
        if (request.severity) changes.severity = request.severity;
        if (request.locationDetail !== undefined)
          changes.locationDetail = requireText(
            request.locationDetail,
            'the location',
          );
        if (request.description !== undefined)
          changes.description = requireText(
            request.description,
            'a description',
          );
        if (request.immediateActionTaken !== undefined)
          changes.immediateActionTaken = request.immediateActionTaken.trim();
        if (request.rootCause !== undefined)
          changes.rootCause = text(request.rootCause) ?? null;
        if (request.investigationSummary !== undefined)
          changes.investigationSummary =
            text(request.investigationSummary) ?? null;
        if (request.lostTimeDays !== undefined)
          changes.lostTimeDays = request.lostTimeDays;
        if (request.estimatedCostMinor !== undefined)
          changes.estimatedCostMinor = request.estimatedCostMinor;
        if (request.isNotifiable !== undefined)
          changes.isNotifiable = request.isNotifiable;
        if (request.authorityNotifiedAt !== undefined)
          changes.authorityNotifiedAt = request.authorityNotifiedAt
            ? new Date(request.authorityNotifiedAt)
            : null;
        if (request.authorityName !== undefined)
          changes.authorityName = text(request.authorityName) ?? null;
        if (request.authorityReference !== undefined)
          changes.authorityReference = text(request.authorityReference) ?? null;

        const after = { ...incident, ...changes };
        if (
          !after.isNotifiable &&
          (after.authorityNotifiedAt || after.authorityName)
        ) {
          throw new BadRequestException(
            'Only a notifiable incident is reported to an authority; mark it notifiable or clear the notification.',
          );
        }
        if (
          Boolean(after.authorityNotifiedAt) !== Boolean(after.authorityName)
        ) {
          throw new BadRequestException(
            'Record both when the authority was notified and which authority it was.',
          );
        }
        if (after.authorityNotifiedAt) {
          if (Number.isNaN(after.authorityNotifiedAt.getTime()))
            throw new BadRequestException(
              'Give when the authority was notified.',
            );
          if (after.authorityNotifiedAt.getTime() > Date.now() + 60_000)
            throw new BadRequestException(
              'The authority can’t have been notified in the future.',
            );
          if (after.authorityNotifiedAt < after.occurredAt)
            throw new BadRequestException(
              'The authority can’t have been notified before the incident happened.',
            );
        }
        const updated = await context.incidents.update(
          scope,
          incident.id,
          changes,
        );
        const changed = Object.keys(changes) as Array<keyof HseIncident>;
        await this.log(context, scope, actor, 'incident', incident.id, {
          action: 'incident.updated',
          summary: `Updated the investigation of incident ${incident.referenceNumber}.`,
          changes: {
            before: Object.fromEntries(
              changed.map((key) => [key, incident[key]]),
            ),
            after: Object.fromEntries(
              changed.map((key) => [key, updated[key]]),
            ),
          },
        });
      },
    );
  }

  async setPeople(
    caller: IncidentCaller,
    incidentId: string,
    people: HseIncidentPersonInput[],
  ): Promise<HseIncidentDetail> {
    return this.contractorStep(
      caller,
      incidentId,
      async (context, scope, actor, incident) => {
        this.requireInvestigating(incident);
        const clean = (value: string | null | undefined) =>
          value?.trim() || null;
        await context.people.replace(
          scope,
          incident.id,
          people.map((person) => ({
            firstName: requireText(person.firstName, 'a first name'),
            lastName: requireText(person.lastName, 'a last name'),
            involvement: person.involvement,
            employerName: clean(person.employerName),
            jobTitle: clean(person.jobTitle),
            injuryDescription: clean(person.injuryDescription),
            bodyPartAffected: clean(person.bodyPartAffected),
            treatmentGiven: clean(person.treatmentGiven),
            statement: clean(person.statement),
          })),
        );
        // Who and what injuries stay out of the activity log: a count only.
        await this.log(context, scope, actor, 'incident', incident.id, {
          action: 'incident.people_updated',
          summary: `Updated the people involved in incident ${incident.referenceNumber}.`,
          metadata: { peopleCount: people.length },
        });
      },
    );
  }

  async submitForClosure(
    caller: IncidentCaller,
    incidentId: string,
  ): Promise<HseIncidentDetail> {
    return this.contractorStep(
      caller,
      incidentId,
      async (context, scope, actor, incident) => {
        const actions = await context.actions.listForIncident(
          scope,
          incident.id,
        );
        assertSubmittable(incident, actions);
        await context.incidents.update(scope, incident.id, {
          status: EHseIncidentStatus.AWAITING_CLOSURE,
          submittedForClosureAt: new Date(),
        });
        await this.log(context, scope, actor, 'incident', incident.id, {
          action: 'incident.submitted_for_closure',
          summary: `Submitted incident ${incident.referenceNumber} for closure.`,
          changes: {
            before: { status: incident.status },
            after: { status: EHseIncidentStatus.AWAITING_CLOSURE },
          },
        });
      },
    );
  }

  async raiseAction(
    caller: IncidentCaller,
    incidentId: string,
    request: RaiseHseCorrectiveActionRequest,
  ): Promise<HseIncidentDetail> {
    return this.contractorStep(
      caller,
      incidentId,
      async (context, scope, actor, incident, today) => {
        this.requireInvestigating(incident);
        if (request.dueDate < today)
          throw new BadRequestException(
            'A corrective action can’t be due in the past.',
          );
        const assignable = await context.roleAssignments.hasAnyActiveRole(
          scope,
          request.assignedToCompanyUserId,
          actor.party.id,
        );
        if (!assignable)
          throw new BadRequestException(
            'Assign the action to a member of your company with a role on this contract.',
          );
        const action = await context.actions.append(scope, {
          hseIncidentId: incident.id,
          hseInspectionFindingId: null,
          assignedToCompanyUserId: request.assignedToCompanyUserId,
          description: requireText(request.description, 'a description'),
          priority: request.priority,
          status: EHseActionStatus.OPEN,
          dueDate: request.dueDate,
          createdById: actor.member.id,
        });
        await this.log(
          context,
          scope,
          actor,
          'hse_corrective_action',
          action.id,
          {
            action: 'corrective_action.raised',
            summary: `Raised a corrective action on incident ${incident.referenceNumber}, due ${request.dueDate}.`,
            metadata: { incidentId: incident.id, priority: action.priority },
          },
        );
      },
    );
  }

  async completeAction(
    caller: IncidentCaller,
    actionId: string,
    note: string,
  ): Promise<HseIncidentDetail> {
    const why = requireText(note, 'what was done');
    return this.actionStep(
      caller,
      actionId,
      EPartyType.AWARDED,
      async (context, scope, actor, incident, action) => {
        this.requireInvestigating(incident);
        if (action.status !== EHseActionStatus.OPEN)
          throw new ConflictException(
            'Only an open corrective action can be completed.',
          );
        await context.actions.update(scope, action.id, {
          status: EHseActionStatus.COMPLETED,
          completedAt: new Date(),
          completedById: actor.member.id,
          completionNote: why,
        });
        await this.log(
          context,
          scope,
          actor,
          'hse_corrective_action',
          action.id,
          {
            action: 'corrective_action.completed',
            summary: `Completed a corrective action on incident ${incident.referenceNumber}.`,
            reason: why,
            metadata: { incidentId: incident.id },
          },
        );
      },
    );
  }

  async cancelAction(
    caller: IncidentCaller,
    actionId: string,
    reason: string,
  ): Promise<HseIncidentDetail> {
    const why = requireText(reason, 'a reason for cancelling it');
    return this.actionStep(
      caller,
      actionId,
      EPartyType.AWARDED,
      async (context, scope, actor, incident, action) => {
        this.requireInvestigating(incident);
        if (action.status !== EHseActionStatus.OPEN)
          throw new ConflictException(
            'Only an open corrective action can be cancelled.',
          );
        await context.actions.update(scope, action.id, {
          status: EHseActionStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledById: actor.member.id,
          cancellationReason: why,
        });
        await this.log(
          context,
          scope,
          actor,
          'hse_corrective_action',
          action.id,
          {
            action: 'corrective_action.cancelled',
            summary: `Cancelled a corrective action on incident ${incident.referenceNumber}.`,
            reason: why,
            metadata: { incidentId: incident.id },
          },
        );
      },
    );
  }

  // --- The client's HSE Manager --------------------------------------------------

  async verifyAction(
    caller: IncidentCaller,
    actionId: string,
  ): Promise<HseIncidentDetail> {
    return this.actionStep(
      caller,
      actionId,
      EPartyType.AWARDING,
      async (context, scope, actor, incident, action) => {
        if (action.status !== EHseActionStatus.COMPLETED)
          throw new ConflictException(
            'Only a completed corrective action can be verified.',
          );
        await context.actions.update(scope, action.id, {
          status: EHseActionStatus.VERIFIED,
          verifiedAt: new Date(),
          verifiedById: actor.member.id,
        });
        await this.log(
          context,
          scope,
          actor,
          'hse_corrective_action',
          action.id,
          {
            action: 'corrective_action.verified',
            summary: `Verified a corrective action on incident ${incident.referenceNumber}.`,
            metadata: { incidentId: incident.id },
          },
        );
      },
    );
  }

  /**
   * Sends a completed action back. If its incident was waiting to be closed,
   * the incident returns to the investigation with the same reason.
   */
  async returnAction(
    caller: IncidentCaller,
    actionId: string,
    reason: string,
  ): Promise<HseIncidentDetail> {
    const why = requireText(reason, 'a reason for returning it');
    return this.actionStep(
      caller,
      actionId,
      EPartyType.AWARDING,
      async (context, scope, actor, incident, action) => {
        if (action.status !== EHseActionStatus.COMPLETED)
          throw new ConflictException(
            'Only a completed corrective action can be returned.',
          );
        await context.actions.update(scope, action.id, {
          status: EHseActionStatus.OPEN,
          completedAt: null,
          completedById: null,
          completionNote: null,
          returnReason: why,
        });
        await this.log(
          context,
          scope,
          actor,
          'hse_corrective_action',
          action.id,
          {
            action: 'corrective_action.returned',
            summary: `Returned a corrective action on incident ${incident.referenceNumber}.`,
            reason: why,
            metadata: { incidentId: incident.id },
          },
        );
        if (incident.status === EHseIncidentStatus.AWAITING_CLOSURE) {
          await this.reopen(context, scope, actor, incident, why);
        }
      },
    );
  }

  async returnIncident(
    caller: IncidentCaller,
    incidentId: string,
    reason: string,
  ): Promise<HseIncidentDetail> {
    const why = requireText(reason, 'a reason for returning it');
    return this.clientStep(
      caller,
      incidentId,
      async (context, scope, actor, incident) => {
        if (incident.status !== EHseIncidentStatus.AWAITING_CLOSURE)
          throw new ConflictException(
            'Only an incident submitted for closure can be returned.',
          );
        await this.reopen(context, scope, actor, incident, why);
      },
    );
  }

  async close(
    caller: IncidentCaller,
    incidentId: string,
    note?: string | null,
  ): Promise<HseIncidentDetail> {
    return this.clientStep(
      caller,
      incidentId,
      async (context, scope, actor, incident) => {
        const actions = await context.actions.listForIncident(
          scope,
          incident.id,
        );
        assertClosable(incident, actions);
        const closureNote = note?.trim() || null;
        await context.incidents.update(scope, incident.id, {
          status: EHseIncidentStatus.CLOSED,
          closedAt: new Date(),
          closedById: actor.member.id,
          closureNote,
        });
        await this.log(context, scope, actor, 'incident', incident.id, {
          action: 'incident.closed',
          summary: `Closed incident ${incident.referenceNumber}.`,
          reason: closureNote,
          changes: {
            before: { status: incident.status },
            after: { status: EHseIncidentStatus.CLOSED },
          },
        });
      },
    );
  }

  // --- Helpers ------------------------------------------------------------------

  private async reopen(
    context: IIncidentContext,
    scope: Scope,
    actor: Actor,
    incident: HseIncident,
    why: string,
  ) {
    await context.incidents.update(scope, incident.id, {
      status: EHseIncidentStatus.UNDER_INVESTIGATION,
      submittedForClosureAt: null,
      returnReason: why,
    });
    await this.log(context, scope, actor, 'incident', incident.id, {
      action: 'incident.returned',
      summary: `Returned incident ${incident.referenceNumber} to the investigation.`,
      reason: why,
      changes: {
        before: { status: incident.status },
        after: { status: EHseIncidentStatus.UNDER_INVESTIGATION },
      },
    });
  }

  private requireInvestigating(incident: HseIncident) {
    assertInvestigable(incident.status);
    if (incident.status === EHseIncidentStatus.REPORTED) {
      throw new ConflictException('Start the investigation first.');
    }
  }

  /** The contractor's HSE Officer or Manager acting on an incident. */
  private async contractorStep(
    caller: IncidentCaller,
    incidentId: string,
    step: (
      context: IIncidentContext,
      scope: Scope,
      actor: Actor,
      incident: HseIncident,
      today: string,
    ) => Promise<void>,
  ): Promise<HseIncidentDetail> {
    const scope = await this.authorizeHse(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDED,
        HSE_ROLES,
        'Only the contractor’s HSE Officer or HSE Manager can investigate an incident.',
      );
      const contract = await this.lockContract(context, scope, actor, 'share');
      const incident = await this.lockIncident(context, scope, incidentId);
      await step(
        context,
        scope,
        actor,
        incident,
        dayInTimeZone(new Date(), contract.timezone),
      );
    });
    return this.detail(scope, true, incidentId);
  }

  /** The client's HSE Manager acting on an incident. */
  private async clientStep(
    caller: IncidentCaller,
    incidentId: string,
    step: (
      context: IIncidentContext,
      scope: Scope,
      actor: Actor,
      incident: HseIncident,
    ) => Promise<void>,
  ): Promise<HseIncidentDetail> {
    const scope = await this.authorizeHse(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDING,
        HSE_MANAGER,
        'Only the client’s HSE Manager can close or return an incident.',
      );
      await this.lockContract(context, scope, actor, 'share');
      const incident = await this.lockIncident(context, scope, incidentId);
      await step(context, scope, actor, incident);
    });
    return this.detail(scope, true, incidentId);
  }

  /** A step on a corrective action: the contractor's HSE role or the client's HSE Manager. */
  private async actionStep(
    caller: IncidentCaller,
    actionId: string,
    side: EPartyType,
    step: (
      context: IIncidentContext,
      scope: Scope,
      actor: Actor,
      incident: HseIncident,
      action: HseCorrectiveAction,
    ) => Promise<void>,
  ): Promise<HseIncidentDetail> {
    const scope = await this.authorizeHse(caller);
    let incidentId = '';
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        side,
        side === EPartyType.AWARDED ? HSE_ROLES : HSE_MANAGER,
        side === EPartyType.AWARDED
          ? 'Only the contractor’s HSE Officer or HSE Manager can complete or cancel a corrective action.'
          : 'Only the client’s HSE Manager can verify or return a corrective action.',
      );
      await this.lockContract(context, scope, actor, 'share');
      const action = await context.actions.findForUpdate(scope, actionId);
      if (!action?.hseIncidentId)
        throw new NotFoundException('Corrective action was not found.');
      const incident = await this.lockIncident(
        context,
        scope,
        action.hseIncidentId,
      );
      if (incident.status === EHseIncidentStatus.CLOSED)
        throw new ConflictException(
          'The incident is closed; its corrective actions can’t change.',
        );
      incidentId = incident.id;
      await step(context, scope, actor, incident, action);
    });
    return this.detail(scope, true, incidentId);
  }

  private async lockIncident(
    context: IIncidentContext,
    scope: Scope,
    incidentId: string,
  ): Promise<HseIncident> {
    const incident = await context.incidents.findForUpdate(scope, incidentId);
    if (!incident) throw new NotFoundException('Incident was not found.');
    return incident;
  }

  /** HSE roles, or the contract's site staff (Project roles). */
  private async authorizeReader(caller: IncidentCaller) {
    const { scope, workspaces } = await this.access.authorizeWithWorkspaces(
      caller.userId,
      caller.companyId,
      caller.contractId,
    );
    const hse = workspaces.includes('hse');
    if (!hse && !workspaces.includes('project')) {
      throw new ForbiddenException(
        'Incidents are for the contract’s HSE roles and site staff.',
      );
    }
    return {
      scope: { contractId: scope.contractId, companyId: scope.companyId },
      hse,
    };
  }

  private async authorizeHse(caller: IncidentCaller): Promise<Scope> {
    const scope = await this.access.authorize(
      caller.userId,
      caller.companyId,
      caller.contractId,
      'hse',
    );
    return { contractId: scope.contractId, companyId: scope.companyId };
  }

  /** One of the roles, on the given side (or either side when null). */
  private async requireRole(
    context: IIncidentContext,
    scope: Scope,
    caller: IncidentCaller,
    side: EPartyType | null,
    roles: readonly ContractRole[],
    refusal: string,
  ): Promise<Actor> {
    const member = await context.memberships.findActiveForUpdate(
      scope,
      caller.userId,
    );
    if (!member)
      throw new ForbiddenException('Active company membership is required.');
    const party = await context.parties.findOwnForShare(scope);
    if (!party) throw new NotFoundException('Contract was not found.');
    if (side === null || party.partyType === side) {
      for (const role of roles) {
        if (
          await context.roleAssignments.hasActiveRoleForShare(
            scope,
            member.id,
            party.id,
            role,
          )
        ) {
          return { member, party };
        }
      }
    }
    throw new ForbiddenException(refusal);
  }

  private async lockContract(
    context: IIncidentContext,
    scope: Scope,
    actor: Actor,
    mode: 'share' | 'update',
  ) {
    const contract = await context.contracts.findActiveForLock(
      scope,
      actor.member.id,
      mode,
    );
    if (!contract)
      throw new ConflictException(
        'This contract is archived; its incidents can’t change.',
      );
    if (!REPORTING_STATUSES.includes(contract.status)) {
      throw new ConflictException(
        `Incidents are recorded while the contract is active, suspended or in its defects liability period; it is ${contract.status.replace(/_/g, ' ')}.`,
      );
    }
    return contract;
  }

  private async today(scope: Scope): Promise<string> {
    const terms = await this.reader.contractTerms(scope);
    return dayInTimeZone(new Date(), terms?.timezone ?? 'UTC');
  }

  private async incidentResponses(
    scope: Scope,
    incidents: HseIncident[],
  ): Promise<HseIncidentResponse[]> {
    const [sites, actions] = await Promise.all([
      this.reader.siteNames(
        scope,
        incidents.map(({ contractSiteId }) => contractSiteId),
      ),
      this.reader.actionsFor(
        scope,
        incidents.map(({ id }) => id),
      ),
    ]);
    return incidents.map((incident) =>
      toHseIncidentResponse(incident, {
        siteName: sites.get(incident.contractSiteId) ?? 'Site',
        openActionCount: actions.filter(
          ({ hseIncidentId, status }) =>
            hseIncidentId === incident.id &&
            (status === EHseActionStatus.OPEN ||
              status === EHseActionStatus.COMPLETED),
        ).length,
      }),
    );
  }

  private async actionResponses(
    scope: Scope,
    actions: HseCorrectiveAction[],
    today: string,
  ): Promise<HseCorrectiveActionResponse[]> {
    const [names, references] = await Promise.all([
      this.reader.memberNames(
        actions.map(({ assignedToCompanyUserId }) => assignedToCompanyUserId),
      ),
      this.reader.incidentReferences(
        scope,
        actions.flatMap(({ hseIncidentId }) =>
          hseIncidentId ? [hseIncidentId] : [],
        ),
      ),
    ]);
    return actions.map((action) =>
      toHseCorrectiveActionResponse(action, {
        assigneeName: names.get(action.assignedToCompanyUserId) ?? null,
        incidentReference: action.hseIncidentId
          ? (references.get(action.hseIncidentId) ?? null)
          : null,
        isOverdue: isActionOverdue(action, today),
      }),
    );
  }

  private async detail(
    scope: Scope,
    hse: boolean,
    incidentId: string,
  ): Promise<HseIncidentDetail> {
    const incident = await this.reader.findIncident(scope, incidentId);
    if (!incident) throw new NotFoundException('Incident was not found.');
    const [[response], actions, people, today] = await Promise.all([
      this.incidentResponses(scope, [incident]),
      this.reader.actionsFor(scope, [incident.id]),
      hse ? this.reader.people(scope, incident.id) : Promise.resolve(null),
      this.today(scope),
    ]);
    return {
      ...response,
      people: people ? people.map(toHseIncidentPerson) : null,
      actions: await this.actionResponses(
        scope,
        actions.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        today,
      ),
    };
  }

  private log(
    context: IIncidentContext,
    scope: Scope,
    actor: Actor,
    entityType: string,
    entityId: string,
    entry: Pick<ActivityEntryInput, 'action' | 'summary'> &
      Partial<Pick<ActivityEntryInput, 'reason' | 'changes' | 'metadata'>>,
  ): Promise<void> {
    return context.activity.record(scope, {
      ...entry,
      entityType,
      entityId,
      contractId: scope.contractId,
      companyId: actor.member.companyId,
      actorUserId: actor.member.id,
      workspace: 'hse',
      occurredAt: new Date(),
    });
  }
}
