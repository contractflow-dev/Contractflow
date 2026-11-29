"use client";

import { CompanyAdminShell } from "@/features/companies/CompanyAdminShell";
import { VariationApprovals } from "../components/variation-approvals";

/** The client Company Administrator's second approval of variations. */
export function VariationApprovalsView({
  contractId,
  variationId,
}: {
  contractId: string;
  variationId?: string;
}) {
  return (
    <CompanyAdminShell>
      {(access) => (
        <VariationApprovals
          companyId={access.company.id}
          contractId={contractId}
          variationId={variationId}
        />
      )}
    </CompanyAdminShell>
  );
}
