import {
  EHseInspectionStatus,
  type HseCorrectiveAction as HseCorrectiveActionResponse,
} from '@contractflow/contracts-schema';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import { toHseCorrectiveActionResponse } from '../dto/incident-response.dto';
import type { HseCorrectiveAction } from '../entities/hse-corrective-action.entity';
import type { IIncidentReader } from '../interface/incident-persistence.interface';
import { isActionOverdue } from './incident.rules';

/** Corrective actions as returned, with their assignee and source named. */
export async function correctiveActionResponses(
  reader: IIncidentReader,
  scope: IContractCompanyScope,
  actions: HseCorrectiveAction[],
  today: string,
): Promise<HseCorrectiveActionResponse[]> {
  const [names, incidents, inspections] = await Promise.all([
    reader.memberNames(
      actions.map(({ assignedToCompanyUserId }) => assignedToCompanyUserId),
    ),
    reader.incidentReferences(
      scope,
      actions.flatMap(({ hseIncidentId }) =>
        hseIncidentId ? [hseIncidentId] : [],
      ),
    ),
    reader.findingInspections(
      scope,
      actions.flatMap(({ hseInspectionFindingId }) =>
        hseInspectionFindingId ? [hseInspectionFindingId] : [],
      ),
    ),
  ]);
  return actions.map((action) => {
    const inspection = action.hseInspectionFindingId
      ? inspections.get(action.hseInspectionFindingId)
      : undefined;
    return toHseCorrectiveActionResponse(action, {
      assigneeName: names.get(action.assignedToCompanyUserId) ?? null,
      incidentReference: action.hseIncidentId
        ? (incidents.get(action.hseIncidentId) ?? null)
        : null,
      inspectionId: inspection?.inspectionId ?? null,
      inspectionReference: inspection?.referenceNumber ?? null,
      isOverdue: isActionOverdue(action, today),
    });
  });
}

/** Whether the party can read an inspection: its own, or the other side's once completed. */
export function canReadInspection(
  inspection: { contractPartyId: string; status: EHseInspectionStatus },
  partyId: string | null,
): boolean {
  return (
    inspection.contractPartyId === partyId ||
    inspection.status === EHseInspectionStatus.COMPLETED
  );
}
