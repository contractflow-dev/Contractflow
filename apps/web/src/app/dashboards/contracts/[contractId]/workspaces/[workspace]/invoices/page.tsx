import { notFound } from "next/navigation";
import { ContractWorkspaceView } from "@/features/contracts/_views/contract-workspace-view";
import { parseContractWorkspace } from "@/features/contracts/contract-workspaces";

/** Finance workspace only; the other workspaces have no invoices. */
export default async function ContractWorkspaceInvoicesPage({
  params,
}: {
  params: Promise<{ contractId: string; workspace: string }>;
}) {
  const { contractId, workspace: segment } = await params;
  const workspace = parseContractWorkspace(segment);
  if (workspace !== "finance") notFound();
  return (
    <ContractWorkspaceView
      contractId={contractId}
      workspace={workspace}
      view="invoices"
    />
  );
}
