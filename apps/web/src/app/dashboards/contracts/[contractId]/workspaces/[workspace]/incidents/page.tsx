import { notFound } from "next/navigation";
import { ContractWorkspaceView } from "@/features/contracts/_views/contract-workspace-view";
import { parseContractWorkspace } from "@/features/contracts/contract-workspaces";

/** HSE and Project workspaces: site staff report incidents from Project. */
export default async function ContractWorkspaceIncidentsPage({
  params,
}: {
  params: Promise<{ contractId: string; workspace: string }>;
}) {
  const { contractId, workspace: segment } = await params;
  const workspace = parseContractWorkspace(segment);
  if (workspace !== "hse" && workspace !== "project") notFound();
  return (
    <ContractWorkspaceView
      contractId={contractId}
      workspace={workspace}
      view="incidents"
    />
  );
}
