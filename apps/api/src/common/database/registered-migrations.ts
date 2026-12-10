import { IdentitySchemaBootstrap1749000000000 } from './migrations/1749000000000-identity-schema-bootstrap';
import { AuthCompanyMembership1760000000000 } from './migrations/1760000000000-auth-company-membership';
import { CompanyAdminWorkflows1761000000000 } from './migrations/1761000000000-company-admin-workflows';
import { CreateDomainSchema1791882600000 } from './migrations/1750000000000-create-domain-schema';
import { ContractRoleRevocationNullable1791882600001 } from './migrations/1791882600001-contract-role-revocation-nullable';
import { NullableActivityRequestContext1791882600002 } from './migrations/1791882600002-nullable-activity-request-context';
import { WorkspaceAdminRole1791882600003 } from './migrations/1791882600003-workspace-admin-role';
import { ContractRoleInvitations1791882600004 } from './migrations/1791882600004-contract-role-invitations';
import { ContractLifecycle1792862700000 } from './migrations/1792862700000-contract-lifecycle';
import { CompanyInvitationExpiryIndex1792862700001 } from './migrations/1792862700001-company-invitation-expiry-index';
import { CompanyInvitationOptionalNames1793100000000 } from './migrations/1793100000000-company-invitation-optional-names';
import { CompanyEmailVerification1793200000000 } from './migrations/1793200000000-company-email-verification';
import { DocumentObjectStorage1793300000000 } from './migrations/1793300000000-document-object-storage';
import { PasswordResetToken1793400000000 } from './migrations/1793400000000-password-reset-token';
import { CompanyLevelDocuments1793500000000 } from './migrations/1793500000000-company-level-documents';
import { CompanyRoleAssignmentIndex1793500000001 } from './migrations/1793500000001-company-role-assignment-index';
import { CompanyMembershipRoles1793600000000 } from './migrations/1793600000000-company-membership-roles';
import { ActivityLogAuditFields1793700000000 } from './migrations/1793700000000-activity-log-audit-fields';
import { MilestoneWorkflow1793800000000 } from './migrations/1793800000000-milestone-workflow';
import { ContractPartyClassification1793900000000 } from './migrations/1793900000000-contract-party-classification';
import { UlidEntityReferences1794000000000 } from './migrations/1794000000000-ulid-entity-references';
import { ContractStatusHistoryValues1794000000001 } from './migrations/1794000000001-contract-status-history-values';
import { SubcontractParentRules1794000000002 } from './migrations/1794000000002-subcontract-parent-rules';
import { ContractPartyRules1794000000003 } from './migrations/1794000000003-contract-party-rules';
import { RemoveActualCompletionDate1794000000004 } from './migrations/1794000000004-remove-actual-completion-date';
import { ContractLifecycleTemplates1794100000000 } from './migrations/1794100000000-contract-lifecycle-templates';
import { ContractVariationWorkflow1794200000000 } from './migrations/1794200000000-contract-variation-workflow';
import { SiteDailyLogWorkflow1794300000000 } from './migrations/1794300000000-site-daily-log-workflow';
import { InvoiceWorkflow1794400000000 } from './migrations/1794400000000-invoice-workflow';
import { PaymentWorkflow1794500000000 } from './migrations/1794500000000-payment-workflow';
import { HseIncidentWorkflow1794600000000 } from './migrations/1794600000000-hse-incident-workflow';
import { HseInspectionWorkflow1794700000000 } from './migrations/1794700000000-hse-inspection-workflow';
import { ScopeAndJoinIndexes1794800000000 } from './migrations/1794800000000-scope-and-join-indexes';
import { ContractGroups1794900000000 } from './migrations/1794900000000-contract-groups';
import { SubcontractsToGroups1795000000000 } from './migrations/1795000000000-subcontracts-to-groups';
import { NotificationsInbox1795100000000 } from './migrations/1795100000000-notifications-inbox';
import { CompanyAuditLogImmutable1795200000000 } from './migrations/1795200000000-company-audit-log-immutable';
import { DropParentContract1795300000000 } from './migrations/1795300000000-drop-parent-contract';

export const registeredMigrations = [
  IdentitySchemaBootstrap1749000000000,
  AuthCompanyMembership1760000000000,
  CompanyAdminWorkflows1761000000000,
  CreateDomainSchema1791882600000,
  ContractRoleRevocationNullable1791882600001,
  NullableActivityRequestContext1791882600002,
  WorkspaceAdminRole1791882600003,
  ContractRoleInvitations1791882600004,
  ContractLifecycle1792862700000,
  CompanyInvitationExpiryIndex1792862700001,
  CompanyInvitationOptionalNames1793100000000,
  CompanyEmailVerification1793200000000,
  DocumentObjectStorage1793300000000,
  PasswordResetToken1793400000000,
  CompanyLevelDocuments1793500000000,
  CompanyRoleAssignmentIndex1793500000001,
  CompanyMembershipRoles1793600000000,
  ActivityLogAuditFields1793700000000,
  MilestoneWorkflow1793800000000,
  ContractPartyClassification1793900000000,
  UlidEntityReferences1794000000000,
  ContractStatusHistoryValues1794000000001,
  SubcontractParentRules1794000000002,
  ContractPartyRules1794000000003,
  RemoveActualCompletionDate1794000000004,
  ContractLifecycleTemplates1794100000000,
  ContractVariationWorkflow1794200000000,
  SiteDailyLogWorkflow1794300000000,
  InvoiceWorkflow1794400000000,
  PaymentWorkflow1794500000000,
  HseIncidentWorkflow1794600000000,
  HseInspectionWorkflow1794700000000,
  ScopeAndJoinIndexes1794800000000,
  ContractGroups1794900000000,
  SubcontractsToGroups1795000000000,
  NotificationsInbox1795100000000,
  CompanyAuditLogImmutable1795200000000,
  DropParentContract1795300000000,
];
