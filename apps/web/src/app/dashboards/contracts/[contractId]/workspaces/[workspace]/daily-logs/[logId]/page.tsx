import { notFound } from "next/navigation";
import { ContractWorkspaceView } from "@/features/contracts/_views/contract-workspace-view";
import { parseContractWorkspace } from "@/features/contracts/contract-workspaces";

/** One daily site log of the Project workspace. */
export default async function ContractWorkspaceDailyLogPage({
  params,
}: {
  params: Promise<{ contractId: string; workspace: string; logId: string }>;
}) {
  const { contractId, workspace: segment, logId } = await params;
  const workspace = parseContractWorkspace(segment);
  if (workspace !== "project") notFound();
  return (
    <ContractWorkspaceView
      contractId={contractId}
      workspace={workspace}
      view="daily-logs"
      logId={logId}
    />
  );
}
