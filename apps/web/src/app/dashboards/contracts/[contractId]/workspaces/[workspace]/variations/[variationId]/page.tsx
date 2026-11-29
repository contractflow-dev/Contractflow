import { notFound } from "next/navigation";
import { ContractWorkspaceView } from "@/features/contracts/_views/contract-workspace-view";
import { parseContractWorkspace } from "@/features/contracts/contract-workspaces";

/** One variation of the Project workspace, with its history. */
export default async function ContractWorkspaceVariationPage({
  params,
}: {
  params: Promise<{
    contractId: string;
    workspace: string;
    variationId: string;
  }>;
}) {
  const { contractId, workspace: segment, variationId } = await params;
  const workspace = parseContractWorkspace(segment);
  if (workspace !== "project") notFound();
  return (
    <ContractWorkspaceView
      contractId={contractId}
      workspace={workspace}
      view="variations"
      variationId={variationId}
    />
  );
}
