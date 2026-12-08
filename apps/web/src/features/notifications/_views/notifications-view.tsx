"use client";

import { CompanyAdminShell } from "@/features/companies/CompanyAdminShell";
import { NotificationsList } from "../notifications-list";

export function NotificationsView() {
  return (
    <CompanyAdminShell>
      {(access) => <NotificationsList companyId={access.company.id} />}
    </CompanyAdminShell>
  );
}
