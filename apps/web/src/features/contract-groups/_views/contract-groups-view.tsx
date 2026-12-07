"use client";

import { CompanyAdminShell } from "@/features/companies/CompanyAdminShell";
import { ContractGroupOverview } from "../components/contract-group-overview";
import { ContractGroupsList } from "../components/contract-groups-list";

export function ContractGroupsView() {
  return (
    <CompanyAdminShell>
      {(access) => (
        <ContractGroupsList
          companyId={access.company.id}
          canManage={access.membership.canManageCompany}
        />
      )}
    </CompanyAdminShell>
  );
}

export function ContractGroupView({ groupId }: { groupId: string }) {
  return (
    <CompanyAdminShell>
      {(access) => (
        <ContractGroupOverview
          companyId={access.company.id}
          groupId={groupId}
          canManage={access.membership.canManageCompany}
        />
      )}
    </CompanyAdminShell>
  );
}
