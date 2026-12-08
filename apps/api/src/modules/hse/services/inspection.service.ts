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
  EHseActionStatus,
  EHseInspectionResult,
  EHseInspectionStatus,
  EPartyType,
  type CompleteHseInspectionRequest,
  type ContractRole,
  type HseInspection as HseInspectionResponse,
  type HseInspectionDetail,
  type HseInspectionFindingInput,
  type HseInspectionListQuery,
  type IPaginatedResponse,
  type RaiseHseCorrectiveActionRequest,
  type ScheduleHseInspectionRequest,
  type UpdateHseInspectionRequest,
} from '@contractflow/contracts-schema';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { dayInTimeZone } from '../../delivery/services/milestone-workflow.rules';
import {
  toHseInspectionFinding,
  toHseInspectionResponse,
} from '../dto/inspection-response.dto';
import type { HseCorrectiveAction } from '../entities/hse-corrective-action.entity';
import type { HseInspectionFinding } from '../entities/hse-inspection-finding.entity';
import type { HseInspection } from '../entities/hse-inspection.entity';
import {
  INCIDENT_READER,
  INCIDENT_UNIT_OF_WORK,
  type IIncidentContext,
  type IIncidentReader,
  type IIncidentUnitOfWork,
} from '../interface/incident-persistence.interface';
import {
  canReadInspection,
  correctiveActionResponses,
} from './action-responses';
import {
  lockLiveContract,
  logHse,
  requireHseRole,
  type HseActor,
} from './hse-steps';
import { HSE_ROLES, requireText } from './incident.rules';
import {
  assertCompletable,
  assertConductedAt,
  assertEditable,
  assertRecording,
  externalInspector,
  inspectionReference,
} from './inspection.rules';
import type { IncidentCaller } from './incident.service';

type Scope = IContractCompanyScope;
type Actor = HseActor;

const HSE_MANAGER: readonly ContractRole[] = [EClientContractRole.HSE_MANAGER];

const OPEN_ACTION: readonly EHseActionStatus[] = [
  EHseActionStatus.OPEN,
  EHseActionStatus.COMPLETED,
];

/**
 * HSE inspections and their findings (decisions of 1 December 2026).
 * Either side's HSE Officer or Manager schedules an inspection of one of
 * the contract's sites, starts it, records the findings item by item and
 * completes it with an overall result; an outside inspector is recorded by
 * name, the member stays accountable. Until it is completed only that side
 * reads it. A non-compliant finding can raise corrective actions for the
 * contractor; a high-risk one must have one before the inspection
 * completes. The contractor's HSE role completes the actions; the client's
 * HSE Manager verifies them or sends them back, as for incidents.
 */
@Injectable()
export class InspectionService {
  constructor(
    private readonly access: ContractAccessService,
    @Inject(INCIDENT_UNIT_OF_WORK)
    private readonly unitOfWork: IIncidentUnitOfWork,
    @Inject(INCIDENT_READER) private readonly reader: IIncidentReader,
  ) {}

  // --- Reads -------------------------------------------------------------------

  async list(
    caller: IncidentCaller,
    query: HseInspectionListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<HseInspectionResponse>> {
    const scope = await this.authorize(caller);
    const partyId = (await this.reader.ownPartyId(scope)) ?? '';
    const page = await this.reader.listInspections(
      scope,
      partyId,
      {
        status: query.status,
        inspectionType: query.inspectionType,
        overallResult: query.overallResult,
        contractSiteId: query.contractSiteId,
        search: query.search,
      },
      { skip: pageOffset(query), take: query.limit },
    );
    return toPaginatedResponse(
      {
        items: await this.responses(scope, page.items),
        total: page.total,
      },
      query,
    );
  }

  async get(
    caller: IncidentCaller,
    inspectionId: string,
  ): Promise<HseInspectionDetail> {
    const scope = await this.authorize(caller);
    return this.detail(scope, inspectionId);
  }

  // --- The inspecting side's HSE roles -----------------------------------------

  async schedule(
    caller: IncidentCaller,
    request: ScheduleHseInspectionRequest,
  ): Promise<HseInspectionDetail> {
    const scope = await this.authorize(caller);
    const external = externalInspector({
      externalInspectorFirstName: request.externalInspectorFirstName ?? null,
      externalInspectorLastName: request.externalInspectorLastName ?? null,
      externalInspectorOrganization:
        request.externalInspectorOrganization ?? null,
    });
    const id = await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireHse(context, scope, caller);
      await lockLiveContract(context, scope, actor, 'update', 'inspections');
      const site = await this.openSite(context, scope, request.contractSiteId);
      const sequence = await context.inspections.nextSequence(scope);
      const inspection = await context.inspections.append(scope, {
        contractSiteId: site.id,
        contractPartyId: actor.party.id,
        inspectorCompanyUserId: actor.member.id,
        sequence,
        referenceNumber: inspectionReference(sequence),
        inspectionType: request.inspectionType,
        status: EHseInspectionStatus.PENDING,
        scheduledDate: request.scheduledDate,
        ...external,
      });
      await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
        action: 'inspection.scheduled',
        summary: `Scheduled inspection ${inspection.referenceNumber} at ${site.name} for ${request.scheduledDate}.`,
        metadata: {
          inspectionType: inspection.inspectionType,
          external: Boolean(external.externalInspectorFirstName),
        },
      });
      return inspection.id;
    });
    return this.detail(scope, id);
  }

  async update(
    caller: IncidentCaller,
    inspectionId: string,
    request: UpdateHseInspectionRequest,
  ): Promise<HseInspectionDetail> {
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection) => {
        assertEditable(inspection.status);
        const changes: Partial<HseInspection> = {};
        if (
          request.contractSiteId &&
          request.contractSiteId !== inspection.contractSiteId
        ) {
          const site = await this.openSite(
            context,
            scope,
            request.contractSiteId,
          );
          changes.contractSiteId = site.id;
        }
        if (request.inspectionType)
          changes.inspectionType = request.inspectionType;
        if (request.scheduledDate) {
          if (inspection.status !== EHseInspectionStatus.PENDING)
            throw new ConflictException(
              'The inspection has started; its scheduled date stays as it was.',
            );
          changes.scheduledDate = request.scheduledDate;
        }
        const touchesExternal =
          request.externalInspectorFirstName !== undefined ||
          request.externalInspectorLastName !== undefined ||
          request.externalInspectorOrganization !== undefined;
        if (touchesExternal) {
          Object.assign(
            changes,
            externalInspector({
              externalInspectorFirstName:
                request.externalInspectorFirstName === undefined
                  ? inspection.externalInspectorFirstName
                  : request.externalInspectorFirstName,
              externalInspectorLastName:
                request.externalInspectorLastName === undefined
                  ? inspection.externalInspectorLastName
                  : request.externalInspectorLastName,
              externalInspectorOrganization:
                request.externalInspectorOrganization === undefined
                  ? inspection.externalInspectorOrganization
                  : request.externalInspectorOrganization,
            }),
          );
        }
        const changed = (
          Object.keys(changes) as Array<keyof HseInspection>
        ).filter((key) => changes[key] !== inspection[key]);
        if (!changed.length) return;
        await context.inspections.update(scope, inspection.id, changes);
        await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
          action: 'inspection.updated',
          summary: `Updated inspection ${inspection.referenceNumber}.`,
          changes: {
            before: Object.fromEntries(
              changed.map((key) => [key, inspection[key]]),
            ),
            after: Object.fromEntries(
              changed.map((key) => [key, changes[key]]),
            ),
          },
        });
      },
    );
  }

  async start(
    caller: IncidentCaller,
    inspectionId: string,
  ): Promise<HseInspectionDetail> {
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection) => {
        if (inspection.status !== EHseInspectionStatus.PENDING) {
          assertEditable(inspection.status);
          throw new ConflictException('The inspection has already started.');
        }
        await context.inspections.update(scope, inspection.id, {
          status: EHseInspectionStatus.IN_PROGRESS,
          startedAt: new Date(),
        });
        await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
          action: 'inspection.started',
          summary: `Started inspection ${inspection.referenceNumber}.`,
          changes: {
            before: { status: inspection.status },
            after: { status: EHseInspectionStatus.IN_PROGRESS },
          },
        });
      },
    );
  }

  async addFinding(
    caller: IncidentCaller,
    inspectionId: string,
    input: HseInspectionFindingInput,
  ): Promise<HseInspectionDetail> {
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection) => {
        assertRecording(inspection.status);
        const itemNumber = await context.findings.nextItemNumber(
          scope,
          inspection.id,
        );
        const finding = await context.findings.append(scope, {
          hseInspectionId: inspection.id,
          itemNumber,
          ...this.findingValues(input),
        });
        await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
          action: 'inspection.finding_recorded',
          summary: `Recorded item ${itemNumber} of inspection ${inspection.referenceNumber}: ${finding.result.replace(/_/g, ' ')}.`,
          metadata: {
            findingId: finding.id,
            result: finding.result,
            riskLevel: finding.riskLevel,
          },
        });
      },
    );
  }

  async updateFinding(
    caller: IncidentCaller,
    inspectionId: string,
    findingId: string,
    input: HseInspectionFindingInput,
  ): Promise<HseInspectionDetail> {
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection) => {
        assertRecording(inspection.status);
        const finding = await this.lockFinding(
          context,
          scope,
          inspection,
          findingId,
        );
        const values = this.findingValues(input);
        if (values.result !== EHseInspectionResult.NON_COMPLIANT) {
          const actions = await context.actions.listForFindings(scope, [
            finding.id,
          ]);
          if (
            actions.some(({ status }) => status !== EHseActionStatus.CANCELLED)
          )
            throw new ConflictException(
              'This finding has corrective actions; it stays non-compliant unless they are cancelled.',
            );
        }
        await context.findings.update(scope, finding.id, values);
        await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
          action: 'inspection.finding_updated',
          summary: `Updated item ${finding.itemNumber} of inspection ${inspection.referenceNumber}.`,
          changes: {
            before: { result: finding.result, riskLevel: finding.riskLevel },
            after: { result: values.result, riskLevel: values.riskLevel },
          },
          metadata: { findingId: finding.id },
        });
      },
    );
  }

  async removeFinding(
    caller: IncidentCaller,
    inspectionId: string,
    findingId: string,
  ): Promise<HseInspectionDetail> {
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection) => {
        assertRecording(inspection.status);
        const finding = await this.lockFinding(
          context,
          scope,
          inspection,
          findingId,
        );
        const actions = await context.actions.listForFindings(scope, [
          finding.id,
        ]);
        if (actions.length)
          throw new ConflictException(
            'This finding has corrective actions, so it stays on the record.',
          );
        await context.findings.delete(scope, finding.id);
        await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
          action: 'inspection.finding_removed',
          summary: `Removed item ${finding.itemNumber} from inspection ${inspection.referenceNumber}.`,
          metadata: { findingId: finding.id },
        });
      },
    );
  }

  async complete(
    caller: IncidentCaller,
    inspectionId: string,
    request: CompleteHseInspectionRequest,
  ): Promise<HseInspectionDetail> {
    const conductedAt = new Date(request.conductedAt);
    assertConductedAt(conductedAt, new Date());
    const summary = requireText(request.summary, 'a summary');
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection) => {
        const findings = await context.findings.listForInspection(
          scope,
          inspection.id,
        );
        const actions = await context.actions.listForFindings(
          scope,
          findings.map(({ id }) => id),
        );
        assertCompletable(inspection.status, findings, actions);
        await context.inspections.update(scope, inspection.id, {
          status: EHseInspectionStatus.COMPLETED,
          conductedAt,
          overallResult: request.overallResult,
          scoreBps: request.scoreBps ?? null,
          summary,
          completedAt: new Date(),
          completedById: actor.member.id,
        });
        await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
          action: 'inspection.completed',
          summary: `Completed inspection ${inspection.referenceNumber}: ${request.overallResult}.`,
          changes: {
            before: { status: inspection.status },
            after: {
              status: EHseInspectionStatus.COMPLETED,
              overallResult: request.overallResult,
            },
          },
          metadata: {
            findings: findings.length,
            nonCompliant: findings.filter(
              ({ result }) => result === EHseInspectionResult.NON_COMPLIANT,
            ).length,
          },
        });
      },
    );
  }

  async cancel(
    caller: IncidentCaller,
    inspectionId: string,
    reason: string,
  ): Promise<HseInspectionDetail> {
    const why = requireText(reason, 'a reason for cancelling it');
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection) => {
        assertEditable(inspection.status);
        const findings = await context.findings.listForInspection(
          scope,
          inspection.id,
        );
        const actions = await context.actions.listForFindings(
          scope,
          findings.map(({ id }) => id),
        );
        if (actions.some(({ status }) => status !== EHseActionStatus.CANCELLED))
          throw new ConflictException(
            'Cancel its corrective actions before cancelling the inspection.',
          );
        await context.inspections.update(scope, inspection.id, {
          status: EHseInspectionStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledById: actor.member.id,
          cancellationReason: why,
        });
        await logHse(context, scope, actor, 'hse_inspection', inspection.id, {
          action: 'inspection.cancelled',
          summary: `Cancelled inspection ${inspection.referenceNumber}.`,
          reason: why,
          changes: {
            before: { status: inspection.status },
            after: { status: EHseInspectionStatus.CANCELLED },
          },
        });
      },
    );
  }

  // --- Corrective actions on findings ------------------------------------------

  /** The inspecting side raises an action for the contractor on a non-compliant finding. */
  async raiseAction(
    caller: IncidentCaller,
    inspectionId: string,
    findingId: string,
    request: RaiseHseCorrectiveActionRequest,
  ): Promise<HseInspectionDetail> {
    return this.ownerStep(
      caller,
      inspectionId,
      async (context, scope, actor, inspection, today) => {
        if (
          inspection.status !== EHseInspectionStatus.IN_PROGRESS &&
          inspection.status !== EHseInspectionStatus.COMPLETED
        )
          throw new ConflictException(
            inspection.status === EHseInspectionStatus.PENDING
              ? 'Start the inspection first.'
              : 'A cancelled inspection can’t raise corrective actions.',
          );
        const finding = await this.lockFinding(
          context,
          scope,
          inspection,
          findingId,
        );
        if (finding.result !== EHseInspectionResult.NON_COMPLIANT)
          throw new BadRequestException(
            'Corrective actions are raised on non-compliant findings.',
          );
        if (request.dueDate < today)
          throw new BadRequestException(
            'A corrective action can’t be due in the past.',
          );
        const contractorId = await this.reader.awardedPartyId(scope);
        const assignable =
          contractorId !== null &&
          (await context.roleAssignments.hasAnyActiveRole(
            scope,
            request.assignedToCompanyUserId,
            contractorId,
          ));
        if (!assignable)
          throw new BadRequestException(
            'Assign the action to a member of the contractor’s team on this contract.',
          );
        const action = await context.actions.append(scope, {
          hseIncidentId: null,
          hseInspectionFindingId: finding.id,
          assignedToCompanyUserId: request.assignedToCompanyUserId,
          description: requireText(request.description, 'a description'),
          priority: request.priority,
          status: EHseActionStatus.OPEN,
          dueDate: request.dueDate,
          createdById: actor.member.id,
        });
        await logHse(
          context,
          scope,
          actor,
          'hse_corrective_action',
          action.id,
          {
            action: 'corrective_action.raised',
            summary: `Raised a corrective action on item ${finding.itemNumber} of inspection ${inspection.referenceNumber}, due ${request.dueDate}.`,
            metadata: {
              inspectionId: inspection.id,
              findingId: finding.id,
              priority: action.priority,
              // Who to notify (workflow notifications).
              assignedToCompanyUserId: action.assignedToCompanyUserId,
            },
          },
        );
      },
    );
  }

  async completeAction(
    caller: IncidentCaller,
    inspectionId: string,
    actionId: string,
    note: string,
  ): Promise<HseInspectionDetail> {
    const why = requireText(note, 'what was done');
    return this.actionStep(
      caller,
      inspectionId,
      actionId,
      {
        side: EPartyType.AWARDED,
        roles: HSE_ROLES,
        refusal:
          'Only the contractor’s HSE Officer or HSE Manager can complete a corrective action.',
      },
      async (context, scope, actor, inspection, finding, action) => {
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
        await this.logAction(
          context,
          scope,
          actor,
          inspection,
          finding,
          action,
          {
            action: 'corrective_action.completed',
            verb: 'Completed',
            reason: why,
          },
        );
      },
    );
  }

  /** The inspecting side withdraws an open action. */
  async cancelAction(
    caller: IncidentCaller,
    inspectionId: string,
    actionId: string,
    reason: string,
  ): Promise<HseInspectionDetail> {
    const why = requireText(reason, 'a reason for cancelling it');
    return this.actionStep(
      caller,
      inspectionId,
      actionId,
      {
        side: 'owner',
        roles: HSE_ROLES,
        refusal:
          'Only the HSE roles of the side that ran the inspection can cancel its corrective actions.',
      },
      async (context, scope, actor, inspection, finding, action) => {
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
        await this.logAction(
          context,
          scope,
          actor,
          inspection,
          finding,
          action,
          {
            action: 'corrective_action.cancelled',
            verb: 'Cancelled',
            reason: why,
          },
        );
      },
    );
  }

  async verifyAction(
    caller: IncidentCaller,
    inspectionId: string,
    actionId: string,
  ): Promise<HseInspectionDetail> {
    return this.actionStep(
      caller,
      inspectionId,
      actionId,
      {
        side: EPartyType.AWARDING,
        roles: HSE_MANAGER,
        refusal:
          'Only the client’s HSE Manager can verify or return a corrective action.',
      },
      async (context, scope, actor, inspection, finding, action) => {
        if (action.status !== EHseActionStatus.COMPLETED)
          throw new ConflictException(
            'Only a completed corrective action can be verified.',
          );
        await context.actions.update(scope, action.id, {
          status: EHseActionStatus.VERIFIED,
          verifiedAt: new Date(),
          verifiedById: actor.member.id,
        });
        await this.logAction(
          context,
          scope,
          actor,
          inspection,
          finding,
          action,
          {
            action: 'corrective_action.verified',
            verb: 'Verified',
          },
        );
      },
    );
  }

  async returnAction(
    caller: IncidentCaller,
    inspectionId: string,
    actionId: string,
    reason: string,
  ): Promise<HseInspectionDetail> {
    const why = requireText(reason, 'a reason for returning it');
    return this.actionStep(
      caller,
      inspectionId,
      actionId,
      {
        side: EPartyType.AWARDING,
        roles: HSE_MANAGER,
        refusal:
          'Only the client’s HSE Manager can verify or return a corrective action.',
      },
      async (context, scope, actor, inspection, finding, action) => {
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
        await this.logAction(
          context,
          scope,
          actor,
          inspection,
          finding,
          action,
          {
            action: 'corrective_action.returned',
            verb: 'Returned',
            reason: why,
          },
        );
      },
    );
  }

  // --- Helpers ------------------------------------------------------------------

  private findingValues(input: HseInspectionFindingInput) {
    return {
      category: requireText(input.category, 'a category'),
      description: requireText(input.description, 'what was checked'),
      result: input.result,
      riskLevel: input.riskLevel,
      recommendation: input.recommendation?.trim() || null,
    };
  }

  private requireHse(
    context: IIncidentContext,
    scope: Scope,
    caller: IncidentCaller,
  ) {
    return requireHseRole(
      context,
      scope,
      caller.userId,
      null,
      HSE_ROLES,
      'Only HSE Officers and HSE Managers run inspections.',
    );
  }

  private async openSite(
    context: IIncidentContext,
    scope: Scope,
    siteId: string,
  ) {
    const site = await context.sites.findForShare(scope, siteId);
    if (!site)
      throw new BadRequestException('Choose one of this contract’s sites.');
    if (site.status === EContractSiteStatus.CLOSED)
      throw new BadRequestException(`${site.name} is closed.`);
    return site;
  }

  /** Locks the inspection; hidden from the other side until it is completed. */
  private async lockInspection(
    context: IIncidentContext,
    scope: Scope,
    actor: Actor,
    inspectionId: string,
  ): Promise<HseInspection> {
    const inspection = await context.inspections.findForUpdate(
      scope,
      inspectionId,
    );
    if (!inspection || !canReadInspection(inspection, actor.party.id))
      throw new NotFoundException('Inspection was not found.');
    return inspection;
  }

  private async lockFinding(
    context: IIncidentContext,
    scope: Scope,
    inspection: HseInspection,
    findingId: string,
  ): Promise<HseInspectionFinding> {
    const finding = await context.findings.findForUpdate(scope, findingId);
    if (!finding || finding.hseInspectionId !== inspection.id)
      throw new NotFoundException('Finding was not found.');
    return finding;
  }

  /** The inspecting side's HSE Officer or Manager acting on its inspection. */
  private async ownerStep(
    caller: IncidentCaller,
    inspectionId: string,
    step: (
      context: IIncidentContext,
      scope: Scope,
      actor: Actor,
      inspection: HseInspection,
      today: string,
    ) => Promise<void>,
  ): Promise<HseInspectionDetail> {
    const scope = await this.authorize(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireHse(context, scope, caller);
      const contract = await lockLiveContract(
        context,
        scope,
        actor,
        'share',
        'inspections',
      );
      const inspection = await this.lockInspection(
        context,
        scope,
        actor,
        inspectionId,
      );
      if (inspection.contractPartyId !== actor.party.id)
        throw new ForbiddenException(
          'Only the side that ran the inspection can change it.',
        );
      await step(
        context,
        scope,
        actor,
        inspection,
        dayInTimeZone(new Date(), contract.timezone),
      );
    });
    return this.detail(scope, inspectionId);
  }

  /** A step on one of the inspection's corrective actions. */
  private async actionStep(
    caller: IncidentCaller,
    inspectionId: string,
    actionId: string,
    who: {
      side: EPartyType | 'owner';
      roles: readonly ContractRole[];
      refusal: string;
    },
    step: (
      context: IIncidentContext,
      scope: Scope,
      actor: Actor,
      inspection: HseInspection,
      finding: HseInspectionFinding,
      action: HseCorrectiveAction,
    ) => Promise<void>,
  ): Promise<HseInspectionDetail> {
    const scope = await this.authorize(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await requireHseRole(
        context,
        scope,
        caller.userId,
        who.side === 'owner' ? null : who.side,
        who.roles,
        who.refusal,
      );
      await lockLiveContract(context, scope, actor, 'share', 'inspections');
      const inspection = await this.lockInspection(
        context,
        scope,
        actor,
        inspectionId,
      );
      if (who.side === 'owner' && inspection.contractPartyId !== actor.party.id)
        throw new ForbiddenException(who.refusal);
      const action = await context.actions.findForUpdate(scope, actionId);
      const finding = action?.hseInspectionFindingId
        ? await context.findings.findForUpdate(
            scope,
            action.hseInspectionFindingId,
          )
        : null;
      if (!action || !finding || finding.hseInspectionId !== inspection.id)
        throw new NotFoundException('Corrective action was not found.');
      await step(context, scope, actor, inspection, finding, action);
    });
    return this.detail(scope, inspectionId);
  }

  private logAction(
    context: IIncidentContext,
    scope: Scope,
    actor: Actor,
    inspection: HseInspection,
    finding: HseInspectionFinding,
    action: HseCorrectiveAction,
    entry: {
      action:
        | 'corrective_action.completed'
        | 'corrective_action.cancelled'
        | 'corrective_action.verified'
        | 'corrective_action.returned';
      verb: string;
      reason?: string;
    },
  ) {
    return logHse(context, scope, actor, 'hse_corrective_action', action.id, {
      action: entry.action,
      summary: `${entry.verb} a corrective action on item ${finding.itemNumber} of inspection ${inspection.referenceNumber}.`,
      reason: entry.reason,
      metadata: { inspectionId: inspection.id, findingId: finding.id },
    });
  }

  private async authorize(caller: IncidentCaller): Promise<Scope> {
    const scope = await this.access.authorize(
      caller.userId,
      caller.companyId,
      caller.contractId,
      'hse',
    );
    return { contractId: scope.contractId, companyId: scope.companyId };
  }

  private async today(scope: Scope): Promise<string> {
    const terms = await this.reader.contractTerms(scope);
    return dayInTimeZone(new Date(), terms?.timezone ?? 'UTC');
  }

  private async responses(
    scope: Scope,
    inspections: HseInspection[],
  ): Promise<HseInspectionResponse[]> {
    const ids = inspections.map(({ id }) => id);
    const [sites, names, findings, awardedId] = await Promise.all([
      this.reader.siteNames(
        scope,
        inspections.map(({ contractSiteId }) => contractSiteId),
      ),
      this.reader.memberNames(
        inspections.map(({ inspectorCompanyUserId }) => inspectorCompanyUserId),
      ),
      this.reader.findingsFor(scope, ids),
      this.reader.awardedPartyId(scope),
    ]);
    const actions = await this.reader.actionsForFindings(
      scope,
      findings.map(({ id }) => id),
    );
    return inspections.map((inspection) => {
      const own = findings.filter(
        ({ hseInspectionId }) => hseInspectionId === inspection.id,
      );
      const ownIds = new Set(own.map(({ id }) => id));
      return toHseInspectionResponse(inspection, {
        siteName: sites.get(inspection.contractSiteId) ?? 'Site',
        inspectorName: names.get(inspection.inspectorCompanyUserId) ?? null,
        partyType:
          inspection.contractPartyId === awardedId
            ? EPartyType.AWARDED
            : EPartyType.AWARDING,
        findingCount: own.length,
        nonCompliantCount: own.filter(
          ({ result }) => result === EHseInspectionResult.NON_COMPLIANT,
        ).length,
        openActionCount: actions.filter(
          ({ hseInspectionFindingId, status }) =>
            hseInspectionFindingId !== null &&
            ownIds.has(hseInspectionFindingId) &&
            OPEN_ACTION.includes(status),
        ).length,
      });
    });
  }

  private async detail(
    scope: Scope,
    inspectionId: string,
  ): Promise<HseInspectionDetail> {
    const [inspection, partyId] = await Promise.all([
      this.reader.findInspection(scope, inspectionId),
      this.reader.ownPartyId(scope),
    ]);
    if (!inspection || !canReadInspection(inspection, partyId))
      throw new NotFoundException('Inspection was not found.');
    const [[response], findings, today] = await Promise.all([
      this.responses(scope, [inspection]),
      this.reader.findingsFor(scope, [inspection.id]),
      this.today(scope),
    ]);
    const actions = await correctiveActionResponses(
      this.reader,
      scope,
      (
        await this.reader.actionsForFindings(
          scope,
          findings.map(({ id }) => id),
        )
      ).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
      today,
    );
    return {
      ...response,
      findings: findings
        .sort((a, b) => a.itemNumber - b.itemNumber)
        .map((finding) =>
          toHseInspectionFinding(
            finding,
            actions.filter(
              ({ hseInspectionFindingId }) =>
                hseInspectionFindingId === finding.id,
            ),
          ),
        ),
    };
  }
}
