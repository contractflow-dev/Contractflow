"use client";

import type { EContractStatus } from "@contractflow/contracts-schema";
import { CompanyAdminShell } from "@/features/companies/CompanyAdminShell";
import { ContractsList } from "../components/contracts-screens";

export function ContractsListView({
  initialStatus,
}: {
  /** The status filter to open with. */
  initialStatus?: EContractStatus;
}) {
  return (
    <CompanyAdminShell>
      {(access) => (
        <ContractsList
          companyId={access.company.id}
          initialStatus={initialStatus}
          canViewArchived={access.membership.canManageCompany}
          canCreateContracts={access.membership.canManageCompany}
        />
      )}
    </CompanyAdminShell>
  );
}
