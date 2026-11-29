import type {
  ContractRole,
  EPaymentStatus,
  InvoiceListQuery,
  PaymentListQuery,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import type { IUnitOfWork } from '../../../common/application/unit-of-work.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { Contract } from '../../contract/entities/contract.entity';
import type { IEvidenceCandidate } from '../../delivery/interface/milestone-workflow-persistence.interface';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import type {
  InvoiceAdjustment,
  InvoiceAttachment,
  InvoiceLineItem,
} from '../entities/invoice-parts.entity';
import type { Invoice } from '../entities/invoice.entity';
import type { Payment } from '../entities/payment.entity';
import type { IInvoiceAttachmentRecord } from '../repositories/invoice-parts.repositories';
import type { IInvoiceVisibility } from '../repositories/invoice.repository';
import type {
  IPaymentVisibility,
  PaymentWithInvoice,
} from '../repositories/payment.repository';

export const INVOICE_UNIT_OF_WORK = Symbol('INVOICE_UNIT_OF_WORK');
export const INVOICE_READER = Symbol('INVOICE_READER');

type Scope = IContractCompanyScope;

/** An approved payment milestone, before what's already invoiced on it. */
export interface IBillableMilestoneRow {
  id: string;
  title: string;
  stageName: string | null;
  amountMinor: string;
  approvedBps: number;
}

interface PartsPort<Row> {
  replace(
    scope: Scope,
    invoiceId: string,
    rows: Array<Partial<Row>>,
  ): Promise<void>;
  listForInvoice(scope: Scope, invoiceId: string): Promise<Row[]>;
}

/** The invoice workflow's totals, shared by the transaction and the reader. */
interface InvoiceTotals {
  billedGross(scope: Scope, excludeInvoiceId?: string): Promise<bigint>;
  advanceRecovered(scope: Scope, excludeInvoiceId?: string): Promise<bigint>;
  invoicedByMilestone(
    scope: Scope,
    milestoneIds: string[],
    excludeInvoiceId?: string,
  ): Promise<Map<string, bigint>>;
  billableMilestones(scope: Scope): Promise<IBillableMilestoneRow[]>;
}

export interface IInvoiceContext {
  memberships: {
    findActiveForUpdate(
      scope: Scope,
      userId: string,
    ): Promise<CompanyUser | null>;
  };
  parties: {
    findOwnForShare(scope: Scope): Promise<ContractParty | null>;
    /** The contract's awarding party: who invoices are billed to. */
    findAwardingForShare(scope: Scope): Promise<ContractParty | null>;
  };
  roleAssignments: {
    hasActiveRoleForShare(
      scope: Scope,
      companyUserId: string,
      contractPartyId: string,
      role: ContractRole,
    ): Promise<boolean>;
  };
  contracts: {
    findActiveForLock(
      scope: Scope,
      companyUserId: string,
      mode: 'share' | 'update',
    ): Promise<Contract | null>;
  };
  invoices: InvoiceTotals & {
    findForUpdate(scope: Scope, invoiceId: string): Promise<Invoice | null>;
    append(scope: Scope, data: Partial<Invoice>): Promise<Invoice>;
    update(
      scope: Scope,
      invoiceId: string,
      changes: Partial<Invoice>,
    ): Promise<Invoice>;
    delete(scope: Scope, invoiceId: string): Promise<void>;
    nextSequence(scope: Scope): Promise<number>;
    findResubmission(scope: Scope, invoiceId: string): Promise<Invoice | null>;
  };
  payments: {
    findForUpdate(scope: Scope, paymentId: string): Promise<Payment | null>;
    append(scope: Scope, data: Partial<Payment>): Promise<Payment>;
    update(
      scope: Scope,
      paymentId: string,
      changes: Partial<Payment>,
    ): Promise<Payment>;
    nextSequence(scope: Scope): Promise<number>;
    findByIdempotencyKey(
      scope: Scope,
      idempotencyKey: string,
    ): Promise<Payment | null>;
    openTotalForInvoice(scope: Scope, invoiceId: string): Promise<bigint>;
  };
  lines: PartsPort<InvoiceLineItem>;
  adjustments: PartsPort<InvoiceAdjustment>;
  attachments: PartsPort<InvoiceAttachment>;
  documents: {
    findEvidenceCandidates(
      scope: Scope,
      documentIds: string[],
    ): Promise<IEvidenceCandidate[]>;
  };
  activity: {
    record(scope: Scope, entry: ActivityEntryInput): Promise<void>;
  };
}

export type IInvoiceUnitOfWork = IUnitOfWork<IInvoiceContext>;

/** The contract's commercial terms, for a reader of its invoices. */
export interface IInvoiceContractTerms {
  currencyCode: Contract['currencyCode'];
  originalValueMinor: string;
  currentValueMinor: string;
  advancePaymentRateBps: number | null;
  /** The (revised) end date plus the defects liability period. */
  retentionReleaseDate: string;
}

export interface IInvoiceReader extends InvoiceTotals {
  ownPartyId(scope: Scope): Promise<string | null>;
  contractTerms(scope: Scope): Promise<IInvoiceContractTerms | null>;
  listInvoices(
    scope: Scope,
    visibility: IInvoiceVisibility,
    filters: InvoiceListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: Invoice[]; total: number }>;
  findInvoice(
    scope: Scope,
    visibility: IInvoiceVisibility,
    invoiceId: string,
  ): Promise<Invoice | null>;
  findResubmission(scope: Scope, invoiceId: string): Promise<Invoice | null>;
  findById(scope: Scope, invoiceId: string): Promise<Invoice | null>;
  lines(
    scope: Scope,
    invoiceId: string,
  ): Promise<Array<InvoiceLineItem & { milestoneTitle: string }>>;
  adjustments(scope: Scope, invoiceIds: string[]): Promise<InvoiceAdjustment[]>;
  attachments(
    scope: Scope,
    invoiceId: string,
  ): Promise<IInvoiceAttachmentRecord[]>;
  submittedInvoices(scope: Scope): Promise<Invoice[]>;
  listPayments(
    scope: Scope,
    visibility: IPaymentVisibility,
    filters: PaymentListQuery,
    page: { skip: number; take: number },
  ): Promise<{ items: PaymentWithInvoice[]; total: number }>;
  findPayment(
    scope: Scope,
    visibility: IPaymentVisibility,
    paymentId: string,
  ): Promise<PaymentWithInvoice | null>;
  paymentCounts(
    scope: Scope,
    visibility: IPaymentVisibility,
  ): Promise<Map<EPaymentStatus, number>>;
}
