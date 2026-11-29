import { VariationApprovalsView } from "@/features/contracts/_views/variation-approvals-view";

/** One variation for the client Company Administrator's second approval. */
export default async function VariationApprovalPage({
  params,
}: {
  params: Promise<{ contractId: string; variationId: string }>;
}) {
  const { contractId, variationId } = await params;
  return (
    <VariationApprovalsView contractId={contractId} variationId={variationId} />
  );
}
