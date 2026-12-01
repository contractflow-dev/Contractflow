import { notFound } from "next/navigation";
import { ContractWorkspaceView } from "@/features/contracts/_views/contract-workspace-view";
import { parseContractWorkspace } from "@/features/contracts/contract-workspaces";

/** One incident, in the HSE or Project workspace. */
export default async function ContractWorkspaceIncidentPage({
  params,
}: {
  params: Promise<{
    contractId: string;
    workspace: string;
    incidentId: string;
  }>;
}) {
  const { contractId, workspace: segment, incidentId } = await params;
  const workspace = parseContractWorkspace(segment);
  if (workspace !== "hse" && workspace !== "project") notFound();
  return (
    <ContractWorkspaceView
      contractId={contractId}
      workspace={workspace}
      view="incidents"
      incidentId={incidentId}
    />
  );
}
