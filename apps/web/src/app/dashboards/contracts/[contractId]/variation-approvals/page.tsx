import { VariationApprovalsView } from "@/features/contracts/_views/variation-approvals-view";

/** Variations waiting for the client Company Administrator's second approval. */
export default async function VariationApprovalsPage({
  params,
}: {
  params: Promise<{ contractId: string }>;
}) {
  const { contractId } = await params;
  return <VariationApprovalsView contractId={contractId} />;
}
