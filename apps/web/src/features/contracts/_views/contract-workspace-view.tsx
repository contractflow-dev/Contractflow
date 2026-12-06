"use client";

import type { AssignableContractWorkspace } from "@contractflow/contracts-schema";
import { CompanyAdminShell } from "@/features/companies/CompanyAdminShell";
import { ContractWorkspace } from "../components/contract-workspace-screens";
import type { ContractWorkspaceView as WorkspaceView } from "../contract-workspaces";

export function ContractWorkspaceView({
  contractId,
  workspace,
  view,
  milestoneId,
  variationId,
  logId,
  invoiceId,
  incidentId,
  inspectionId,
}: {
  contractId: string;
  workspace: AssignableContractWorkspace;
  view: WorkspaceView;
  /** One milestone's page, within the milestones view. */
  milestoneId?: string;
  /** One variation's page, within the variations view. */
  variationId?: string;
  /** One daily log's page, within the daily logs view. */
  logId?: string;
  /** One invoice's page, within the invoices view. */
  invoiceId?: string;
  /** One incident's page, within the incidents view. */
  incidentId?: string;
  /** One inspection's page, within the inspections view. */
  inspectionId?: string;
}) {
  return (
    <CompanyAdminShell>
      {(access) => (
        <ContractWorkspace
          companyId={access.company.id}
          contractId={contractId}
          workspace={workspace}
          view={view}
          milestoneId={milestoneId}
          variationId={variationId}
          logId={logId}
          invoiceId={invoiceId}
          incidentId={incidentId}
          inspectionId={inspectionId}
          viewer={{
            membershipId: access.membership.id,
            companyName: access.company.name,
          }}
        />
      )}
    </CompanyAdminShell>
  );
}
