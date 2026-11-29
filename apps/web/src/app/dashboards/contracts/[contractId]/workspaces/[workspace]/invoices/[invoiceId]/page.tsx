import { notFound } from "next/navigation";
import { ContractWorkspaceView } from "@/features/contracts/_views/contract-workspace-view";
import { parseContractWorkspace } from "@/features/contracts/contract-workspaces";

/** One invoice of the Finance workspace. */
export default async function ContractWorkspaceInvoicePage({
  params,
}: {
  params: Promise<{ contractId: string; workspace: string; invoiceId: string }>;
}) {
  const { contractId, workspace: segment, invoiceId } = await params;
  const workspace = parseContractWorkspace(segment);
  if (workspace !== "finance") notFound();
  return (
    <ContractWorkspaceView
      contractId={contractId}
      workspace={workspace}
      view="invoices"
      invoiceId={invoiceId}
    />
  );
}
