import { notFound } from "next/navigation";
import { ContractWorkspaceView } from "@/features/contracts/_views/contract-workspace-view";
import { parseContractWorkspace } from "@/features/contracts/contract-workspaces";

/** One inspection, in the HSE workspace. */
export default async function ContractWorkspaceInspectionPage({
  params,
}: {
  params: Promise<{
    contractId: string;
    workspace: string;
    inspectionId: string;
  }>;
}) {
  const { contractId, workspace: segment, inspectionId } = await params;
  const workspace = parseContractWorkspace(segment);
  if (workspace !== "hse") notFound();
  return (
    <ContractWorkspaceView
      contractId={contractId}
      workspace={workspace}
      view="inspections"
      inspectionId={inspectionId}
    />
  );
}
