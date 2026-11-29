import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BILLED_INVOICE_STATUSES,
  EClientContractRole,
  EContractStatus,
  EDocumentCategory,
  EDocumentVisibility,
  EInvoiceAdjustmentType,
  EInvoiceStatus,
  EPartyType,
  EPaymentStatus,
  type BillableMilestone,
  type ContractRole,
  type CreateInvoiceRequest,
  type FinanceSummary,
  type IPaginatedResponse,
  type Invoice as InvoiceResponse,
  type InvoiceDetail,
  type InvoiceListQuery,
  type UpdateInvoiceRequest,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import type { Contract } from '../../contract/entities/contract.entity';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { dayInTimeZone } from '../../delivery/services/milestone-workflow.rules';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import {
  toInvoiceAdjustmentLine,
  toInvoiceLine,
  toInvoiceResponse,
} from '../dto/invoice-response.dto';
import type { Invoice } from '../entities/invoice.entity';
import {
  INVOICE_READER,
  INVOICE_UNIT_OF_WORK,
  type IInvoiceContext,
  type IInvoiceReader,
  type IInvoiceUnitOfWork,
} from '../interface/invoice-persistence.interface';
import type { IInvoiceVisibility } from '../repositories/invoice.repository';
import {
  addDays,
  approvedAmount,
  assertLines,
  assertPeriod,
  calculateInvoice,
  invoiceNumber,
  overValueWarning,
} from './invoice.rules';

export interface InvoiceCaller {
  userId: string;
  companyId: string;
  contractId: string;
}

type Scope = IContractCompanyScope;

interface Actor {
  member: CompanyUser;
  party: ContractParty;
}

/**
 * Finance roles. Their stored values are shared by both sides; the side
 * comes from the party the role is held through.
 */
const FINANCE_ROLES: readonly ContractRole[] = [
  EClientContractRole.FINANCE_OFFICER,
  EClientContractRole.FINANCE_DIRECTOR,
];

/** Invoicing runs while work is billable: active, defects period, completed. */
const INVOICING_STATUSES: readonly EContractStatus[] = [
  EContractStatus.ACTIVE,
  EContractStatus.DEFECTS_LIABILITY,
  EContractStatus.COMPLETED,
];

const ATTACHMENT_CATEGORIES: readonly string[] = [
  EDocumentCategory.INVOICE,
  EDocumentCategory.CERTIFICATE,
  EDocumentCategory.REPORT,
  EDocumentCategory.OTHER,
];

const BILLED = BILLED_INVOICE_STATUSES as readonly string[];

/**
 * Invoices (decisions of 30 November 2026). The contractor's Finance
 * Officer or Finance Director drafts an invoice of approved payment
 * milestones and submits it; the client's Finance Officer or Finance
 * Director certifies or rejects it, with a reason. Retention and advance
 * recovery come from the contract's rates; VAT and withholding tax from
 * the rates entered. Amounts are recalculated, and what remains billable
 * on each milestone is checked again, when the invoice is submitted. A
 * rejected invoice stays on file; a new invoice resubmits it.
 *
 * Access: Finance workspace roles through `ContractAccessService.authorize`,
 * then the exact finance role on the right side inside the transaction.
 */
@Injectable()
export class InvoiceService {
  constructor(
    private readonly access: ContractAccessService,
    @Inject(INVOICE_UNIT_OF_WORK)
    private readonly unitOfWork: IInvoiceUnitOfWork,
    @Inject(INVOICE_READER) private readonly reader: IInvoiceReader,
  ) {}

  // --- Reads -------------------------------------------------------------------

  async list(
    caller: InvoiceCaller,
    query: InvoiceListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<InvoiceResponse>> {
    const { scope, visibility } = await this.authorizeReader(caller);
    const page = await this.reader.listInvoices(
      scope,
      visibility,
      { status: query.status, search: query.search },
      { skip: pageOffset(query), take: query.limit },
    );
    return toPaginatedResponse(
      { items: page.items.map(toInvoiceResponse), total: page.total },
      query,
    );
  }

  async get(caller: InvoiceCaller, invoiceId: string): Promise<InvoiceDetail> {
    const { scope, visibility } = await this.authorizeReader(caller);
    return this.detail(scope, visibility, invoiceId);
  }

  async billableMilestones(
    caller: InvoiceCaller,
  ): Promise<BillableMilestone[]> {
    const { scope } = await this.authorizeReader(caller);
    const rows = await this.reader.billableMilestones(scope);
    const invoiced = await this.reader.invoicedByMilestone(
      scope,
      rows.map(({ id }) => id),
    );
    return rows.map((row) => {
      const approved = approvedAmount(row.amountMinor, row.approvedBps);
      const billed = invoiced.get(row.id) ?? 0n;
      const left = approved - billed;
      return {
        milestoneId: row.id,
        title: row.title,
        stageName: row.stageName,
        amountMinor: row.amountMinor,
        approvedBps: row.approvedBps,
        approvedAmountMinor: approved.toString(),
        invoicedMinor: billed.toString(),
        billableMinor: (left > 0n ? left : 0n).toString(),
      };
    });
  }

  async summary(caller: InvoiceCaller): Promise<FinanceSummary> {
    const { scope, visibility } = await this.authorizeReader(caller);
    // The payments the viewer's side sees: the contractor's, once approved.
    const payments = await this.reader.paymentCounts(scope, visibility);
    const terms = await this.reader.contractTerms(scope);
    if (!terms) throw new NotFoundException('Contract was not found.');
    const invoices = await this.reader.submittedInvoices(scope);
    const certified = invoices.filter(({ status }) =>
      [
        EInvoiceStatus.CERTIFIED,
        EInvoiceStatus.PARTIALLY_PAID,
        EInvoiceStatus.PAID,
      ].includes(status),
    );
    const adjustments = await this.reader.adjustments(
      scope,
      certified.map(({ id }) => id),
    );
    const sum = (values: string[]) =>
      values.reduce((total, value) => total + BigInt(value), 0n);
    const advanceRate = terms.advancePaymentRateBps ?? 0;
    return {
      currencyCode: terms.currencyCode,
      originalValueMinor: terms.originalValueMinor,
      currentValueMinor: terms.currentValueMinor,
      billedMinor: sum(
        invoices
          .filter(({ status }) => BILLED.includes(status))
          .map(({ grossAmountMinor }) => grossAmountMinor),
      ).toString(),
      certifiedMinor: sum(
        certified.map(({ grossAmountMinor }) => grossAmountMinor),
      ).toString(),
      paidMinor: sum(
        invoices.map(({ amountPaidMinor }) => amountPaidMinor),
      ).toString(),
      retentionHeldMinor: (-sum(
        adjustments
          .filter(
            ({ adjustmentType }) =>
              adjustmentType === EInvoiceAdjustmentType.RETENTION,
          )
          .map(({ amountMinor }) => amountMinor),
      )).toString(),
      retentionReleaseDate: terms.retentionReleaseDate,
      advanceTotalMinor: (
        (BigInt(terms.originalValueMinor) * BigInt(advanceRate)) /
        10_000n
      ).toString(),
      advanceRecoveredMinor: (
        await this.reader.advanceRecovered(scope)
      ).toString(),
      awaitingCertification: invoices.filter(
        ({ status }) => status === EInvoiceStatus.SUBMITTED,
      ).length,
      paymentsAwaitingApproval:
        payments.get(EPaymentStatus.PENDING_APPROVAL) ?? 0,
      paymentsAwaitingReceipt: payments.get(EPaymentStatus.APPROVED) ?? 0,
    };
  }

  // --- The contractor's finance role -------------------------------------------

  async create(
    caller: InvoiceCaller,
    request: CreateInvoiceRequest,
  ): Promise<InvoiceDetail> {
    const scope = await this.authorizeFinance(caller);
    assertPeriod(request.periodStart, request.periodEnd);
    const id = await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDED,
        'raise an invoice',
      );
      // Update lock: numbers are taken, and billable amounts checked, one at a time.
      const contract = await this.lockContract(context, scope, actor, 'update');
      const billedTo = await context.parties.findAwardingForShare(scope);
      if (!billedTo)
        throw new ConflictException('The contract has no client to bill.');
      if (request.resubmitsInvoiceId) {
        await this.assertResubmittable(
          context,
          scope,
          actor,
          request.resubmitsInvoiceId,
        );
      }
      const lines = request.lines.map((line) => ({
        ...line,
        amount: BigInt(line.amountMinor),
      }));
      const titles = await this.assertBillable(context, scope, lines);
      const attachments = await this.resolveAttachments(
        context,
        scope,
        actor,
        request.attachments ?? [],
      );
      const vat = request.vatRateBps ?? 0;
      const wht = request.withholdingTaxRateBps ?? 0;
      const sequence = await context.invoices.nextSequence(scope);
      const totals = await this.totals(
        context,
        scope,
        contract,
        lines,
        vat,
        wht,
      );
      const invoice = await context.invoices.append(scope, {
        issuedByPartyId: actor.party.id,
        billedToPartyId: billedTo.id,
        sequence,
        invoiceNumber: invoiceNumber(sequence),
        invoiceType: request.invoiceType,
        status: EInvoiceStatus.DRAFT,
        issueDate: null,
        dueDate: null,
        periodStart: request.periodStart,
        periodEnd: request.periodEnd,
        currencyCode: contract.currencyCode,
        grossAmountMinor: totals.grossMinor.toString(),
        adjustmentsTotalMinor: totals.adjustmentsTotalMinor.toString(),
        netPayableMinor: totals.netPayableMinor.toString(),
        amountPaidMinor: '0',
        vatRateBps: vat,
        withholdingTaxRateBps: wht,
        resubmitsInvoiceId: request.resubmitsInvoiceId ?? null,
        createdById: actor.member.id,
      });
      await this.writeParts(
        context,
        scope,
        invoice,
        contract,
        lines,
        titles,
        totals.adjustments,
        attachments,
      );
      await this.record(context, scope, actor, invoice, {
        action: 'invoice.created',
        summary: `Drafted invoice ${invoice.invoiceNumber}.`,
      });
      return invoice.id;
    });
    return this.detail(scope, await this.visibilityFor(scope), id);
  }

  async update(
    caller: InvoiceCaller,
    invoiceId: string,
    request: UpdateInvoiceRequest,
  ): Promise<InvoiceDetail> {
    const scope = await this.authorizeFinance(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDED,
        'change an invoice',
      );
      const contract = await this.lockContract(context, scope, actor, 'update');
      const invoice = await this.lockOwnDraft(context, scope, actor, invoiceId);
      const periodStart = request.periodStart ?? String(invoice.periodStart);
      const periodEnd = request.periodEnd ?? String(invoice.periodEnd);
      assertPeriod(periodStart.slice(0, 10), periodEnd.slice(0, 10));
      const current = await context.lines.listForInvoice(scope, invoice.id);
      const lines = request.lines
        ? request.lines.map((line) => ({
            ...line,
            amount: BigInt(line.amountMinor),
          }))
        : current.map((line) => ({
            milestoneId: line.milestoneId,
            amountMinor: line.amountMinor,
            description: line.description,
            amount: BigInt(line.amountMinor),
          }));
      const titles = await this.assertBillable(
        context,
        scope,
        lines,
        invoice.id,
      );
      const vat = request.vatRateBps ?? invoice.vatRateBps;
      const wht =
        request.withholdingTaxRateBps ?? invoice.withholdingTaxRateBps;
      const totals = await this.totals(
        context,
        scope,
        contract,
        lines,
        vat,
        wht,
        invoice.id,
      );
      const attachments = request.attachments
        ? await this.resolveAttachments(
            context,
            scope,
            actor,
            request.attachments,
          )
        : undefined;
      const updated = await context.invoices.update(scope, invoice.id, {
        ...(request.invoiceType ? { invoiceType: request.invoiceType } : {}),
        periodStart,
        periodEnd,
        vatRateBps: vat,
        withholdingTaxRateBps: wht,
        grossAmountMinor: totals.grossMinor.toString(),
        adjustmentsTotalMinor: totals.adjustmentsTotalMinor.toString(),
        netPayableMinor: totals.netPayableMinor.toString(),
      });
      await this.writeParts(
        context,
        scope,
        updated,
        contract,
        lines,
        titles,
        totals.adjustments,
        attachments,
      );
      await this.record(context, scope, actor, updated, {
        action: 'invoice.updated',
        summary: `Changed draft invoice ${updated.invoiceNumber}.`,
        changes: {
          before: {
            grossAmountMinor: invoice.grossAmountMinor,
            netPayableMinor: invoice.netPayableMinor,
          },
          after: {
            grossAmountMinor: updated.grossAmountMinor,
            netPayableMinor: updated.netPayableMinor,
          },
        },
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), invoiceId);
  }

  /**
   * Submits a draft: what remains billable is checked again and the totals
   * recalculated with the contract's current rates, then the issue date and
   * the due date (issue date plus the payment terms) are set.
   */
  async submit(
    caller: InvoiceCaller,
    invoiceId: string,
  ): Promise<InvoiceDetail> {
    const scope = await this.authorizeFinance(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDED,
        'submit an invoice',
      );
      const contract = await this.lockContract(context, scope, actor, 'update');
      const invoice = await this.lockOwnDraft(context, scope, actor, invoiceId);
      const current = await context.lines.listForInvoice(scope, invoice.id);
      const lines = current.map((line) => ({
        milestoneId: line.milestoneId,
        amountMinor: line.amountMinor,
        description: line.description,
        amount: BigInt(line.amountMinor),
      }));
      await this.assertBillable(context, scope, lines, invoice.id);
      const totals = await this.totals(
        context,
        scope,
        contract,
        lines,
        invoice.vatRateBps,
        invoice.withholdingTaxRateBps,
        invoice.id,
      );
      await context.adjustments.replace(
        scope,
        invoice.id,
        adjustmentRows(contract, totals.adjustments),
      );
      const now = new Date();
      const issueDate = dayInTimeZone(now, contract.timezone);
      const updated = await context.invoices.update(scope, invoice.id, {
        status: EInvoiceStatus.SUBMITTED,
        grossAmountMinor: totals.grossMinor.toString(),
        adjustmentsTotalMinor: totals.adjustmentsTotalMinor.toString(),
        netPayableMinor: totals.netPayableMinor.toString(),
        issueDate,
        dueDate: addDays(issueDate, contract.paymentTermsDays),
        submittedAt: now,
        submittedById: actor.member.id,
      });
      await this.record(context, scope, actor, updated, {
        action: 'invoice.submitted',
        summary: `Submitted invoice ${updated.invoiceNumber} for certification.`,
        changes: {
          before: { status: invoice.status },
          after: { status: updated.status },
        },
        metadata: {
          netPayableMinor: updated.netPayableMinor,
          dueDate: updated.dueDate,
        },
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), invoiceId);
  }

  async discard(caller: InvoiceCaller, invoiceId: string): Promise<void> {
    const scope = await this.authorizeFinance(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDED,
        'discard an invoice',
      );
      await this.lockContract(context, scope, actor, 'share');
      const invoice = await this.lockOwnDraft(context, scope, actor, invoiceId);
      await context.invoices.delete(scope, invoice.id);
      await this.record(context, scope, actor, invoice, {
        action: 'invoice.draft_discarded',
        summary: `Discarded draft invoice ${invoice.invoiceNumber}.`,
      });
    });
  }

  // --- The client's finance role ------------------------------------------------

  async certify(
    caller: InvoiceCaller,
    invoiceId: string,
    note?: string | null,
  ): Promise<InvoiceDetail> {
    const scope = await this.authorizeFinance(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDING,
        'certify an invoice',
      );
      await this.lockContract(context, scope, actor, 'share');
      const invoice = await this.lockSubmitted(context, scope, invoiceId);
      const now = new Date();
      const updated = await context.invoices.update(scope, invoice.id, {
        status: EInvoiceStatus.CERTIFIED,
        certifiedAt: now,
        certifiedById: actor.member.id,
        certificationNote: note?.trim() || null,
      });
      await this.record(context, scope, actor, updated, {
        action: 'invoice.certified',
        summary: `Certified invoice ${updated.invoiceNumber}.`,
        reason: updated.certificationNote,
        changes: {
          before: { status: invoice.status },
          after: { status: updated.status },
        },
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), invoiceId);
  }

  async reject(
    caller: InvoiceCaller,
    invoiceId: string,
    reason: string,
  ): Promise<InvoiceDetail> {
    const scope = await this.authorizeFinance(caller);
    const why = reason.trim();
    if (!why)
      throw new BadRequestException('Give a reason for rejecting the invoice.');
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDING,
        'reject an invoice',
      );
      await this.lockContract(context, scope, actor, 'share');
      const invoice = await this.lockSubmitted(context, scope, invoiceId);
      const updated = await context.invoices.update(scope, invoice.id, {
        status: EInvoiceStatus.REJECTED,
        rejectedAt: new Date(),
        rejectedById: actor.member.id,
        rejectionReason: why,
      });
      await this.record(context, scope, actor, updated, {
        action: 'invoice.rejected',
        summary: `Rejected invoice ${updated.invoiceNumber}.`,
        reason: why,
        changes: {
          before: { status: invoice.status },
          after: { status: updated.status },
        },
      });
    });
    return this.detail(scope, await this.visibilityFor(scope), invoiceId);
  }

  // --- Helpers ------------------------------------------------------------------

  private async authorizeFinance(caller: InvoiceCaller): Promise<Scope> {
    const scope = await this.access.authorize(
      caller.userId,
      caller.companyId,
      caller.contractId,
      'finance',
    );
    return { contractId: scope.contractId, companyId: scope.companyId };
  }

  private async authorizeReader(caller: InvoiceCaller) {
    const scope = await this.authorizeFinance(caller);
    return { scope, visibility: await this.visibilityFor(scope) };
  }

  private async visibilityFor(scope: Scope): Promise<IInvoiceVisibility> {
    return { viewerPartyId: await this.reader.ownPartyId(scope) };
  }

  /** A finance role on the given side, checked in the transaction. */
  private async requireRole(
    context: IInvoiceContext,
    scope: Scope,
    caller: InvoiceCaller,
    side: EPartyType,
    what: string,
  ): Promise<Actor> {
    const member = await context.memberships.findActiveForUpdate(
      scope,
      caller.userId,
    );
    if (!member)
      throw new ForbiddenException('Active company membership is required.');
    const party = await context.parties.findOwnForShare(scope);
    if (!party) throw new NotFoundException('Contract was not found.');
    let holds = false;
    if (party.partyType === side) {
      for (const role of FINANCE_ROLES) {
        if (
          await context.roleAssignments.hasActiveRoleForShare(
            scope,
            member.id,
            party.id,
            role,
          )
        ) {
          holds = true;
          break;
        }
      }
    }
    if (!holds) {
      const who = side === EPartyType.AWARDED ? 'contractor’s' : 'client’s';
      throw new ForbiddenException(
        `Only the ${who} Finance Officer or Finance Director can ${what}.`,
      );
    }
    return { member, party };
  }

  private async lockContract(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    mode: 'share' | 'update',
  ): Promise<Contract> {
    const contract = await context.contracts.findActiveForLock(
      scope,
      actor.member.id,
      mode,
    );
    if (!contract)
      throw new ConflictException(
        'This contract is archived; its invoices can’t change.',
      );
    if (!INVOICING_STATUSES.includes(contract.status)) {
      throw new ConflictException(
        `Invoices can be raised and decided while the contract is active, in its defects liability period or completed; it is ${contract.status.replace(/_/g, ' ')}.`,
      );
    }
    return contract;
  }

  private async lockOwnDraft(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    invoiceId: string,
  ) {
    const invoice = await context.invoices.findForUpdate(scope, invoiceId);
    if (!invoice || invoice.issuedByPartyId !== actor.party.id) {
      throw new NotFoundException('Invoice was not found.');
    }
    if (invoice.status !== EInvoiceStatus.DRAFT) {
      throw new ConflictException(
        'A submitted invoice can’t change; resubmit it as a new invoice if it is rejected.',
      );
    }
    return invoice;
  }

  private async lockSubmitted(
    context: IInvoiceContext,
    scope: Scope,
    invoiceId: string,
  ) {
    const invoice = await context.invoices.findForUpdate(scope, invoiceId);
    if (!invoice || invoice.status === EInvoiceStatus.DRAFT) {
      throw new NotFoundException('Invoice was not found.');
    }
    if (invoice.status !== EInvoiceStatus.SUBMITTED) {
      throw new ConflictException(
        `A ${invoice.status.replace(/_/g, ' ')} invoice can’t be decided again.`,
      );
    }
    return invoice;
  }

  private async assertResubmittable(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    invoiceId: string,
  ) {
    const original = await context.invoices.findForUpdate(scope, invoiceId);
    if (
      !original ||
      original.issuedByPartyId !== actor.party.id ||
      original.status !== EInvoiceStatus.REJECTED
    ) {
      throw new BadRequestException(
        'An invoice can only resubmit one of your rejected invoices.',
      );
    }
    if (await context.invoices.findResubmission(scope, invoiceId)) {
      throw new ConflictException(
        'That rejected invoice has already been resubmitted.',
      );
    }
  }

  /** The lines bill approved payment milestones within what remains; returns their titles. */
  private async assertBillable(
    context: IInvoiceContext,
    scope: Scope,
    lines: Array<{ milestoneId: string; amount: bigint }>,
    excludeInvoiceId?: string,
  ): Promise<Map<string, string>> {
    const rows = await context.invoices.billableMilestones(scope);
    const invoiced = await context.invoices.invoicedByMilestone(
      scope,
      rows.map(({ id }) => id),
      excludeInvoiceId,
    );
    const billable = new Map(
      rows.map((row) => [
        row.id,
        {
          title: row.title,
          billableMinor:
            approvedAmount(row.amountMinor, row.approvedBps) -
            (invoiced.get(row.id) ?? 0n),
        },
      ]),
    );
    assertLines(
      lines.map(({ milestoneId, amount }) => ({
        milestoneId,
        amountMinor: amount,
      })),
      billable,
    );
    return new Map(rows.map(({ id, title }) => [id, title]));
  }

  private async totals(
    context: IInvoiceContext,
    scope: Scope,
    contract: Contract,
    lines: Array<{ amount: bigint }>,
    vatRateBps: number,
    withholdingTaxRateBps: number,
    excludeInvoiceId?: string,
  ) {
    return calculateInvoice({
      lineAmounts: lines.map(({ amount }) => amount),
      retentionRateBps: contract.retentionRateBps,
      advancePaymentRateBps: contract.advancePaymentRateBps,
      originalValueMinor: contract.originalValueMinor,
      advanceRecoveredMinor: await context.invoices.advanceRecovered(
        scope,
        excludeInvoiceId,
      ),
      vatRateBps,
      withholdingTaxRateBps,
    });
  }

  private async writeParts(
    context: IInvoiceContext,
    scope: Scope,
    invoice: Invoice,
    contract: Contract,
    lines: Array<{
      milestoneId: string;
      amount: bigint;
      description?: string | null;
    }>,
    titles: Map<string, string>,
    adjustments: ReturnType<typeof calculateInvoice>['adjustments'],
    attachments?: Array<{
      documentId: string;
      documentVersionId: string;
      caption: string | null;
    }>,
  ): Promise<void> {
    await context.lines.replace(
      scope,
      invoice.id,
      lines.map((line, index) => ({
        milestoneId: line.milestoneId,
        lineNumber: index + 1,
        description:
          line.description?.trim() ||
          titles.get(line.milestoneId) ||
          'Milestone',
        quantityMilli: '1000',
        unitOfMeasure: 'milestone',
        unitPriceMinor: line.amount.toString(),
        amountMinor: line.amount.toString(),
        currencyCode: contract.currencyCode,
      })),
    );
    await context.adjustments.replace(
      scope,
      invoice.id,
      adjustmentRows(contract, adjustments),
    );
    if (attachments) {
      await context.attachments.replace(
        scope,
        invoice.id,
        attachments.map((row, index) => ({ ...row, position: index + 1 })),
      );
    }
  }

  private async resolveAttachments(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    references: ReadonlyArray<{ documentId: string; caption?: string | null }>,
  ) {
    const ids = references.map(({ documentId }) => documentId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Each document can be attached once.');
    if (!ids.length) return [];
    const candidates = new Map(
      (await context.documents.findEvidenceCandidates(scope, ids)).map((c) => [
        c.documentId,
        c,
      ]),
    );
    return references.map((reference) => {
      const candidate = candidates.get(reference.documentId);
      if (!candidate || candidate.ownerCompanyId !== actor.member.companyId) {
        throw new BadRequestException(
          'Attachments must be documents your company uploaded to this contract.',
        );
      }
      if (candidate.visibility !== EDocumentVisibility.PUBLIC) {
        throw new BadRequestException(
          `“${candidate.title}” is visible to your company only; share it with all parties.`,
        );
      }
      if (!ATTACHMENT_CATEGORIES.includes(candidate.category)) {
        throw new BadRequestException(
          `“${candidate.title}” belongs to another workspace; use an invoice, certificate, report or other document.`,
        );
      }
      if (!candidate.currentVersionId)
        throw new BadRequestException(
          `“${candidate.title}” has no finished upload yet.`,
        );
      return {
        documentId: candidate.documentId,
        documentVersionId: candidate.currentVersionId,
        caption: reference.caption?.trim() || null,
      };
    });
  }

  private async detail(
    scope: Scope,
    visibility: IInvoiceVisibility,
    invoiceId: string,
  ): Promise<InvoiceDetail> {
    const invoice = await this.reader.findInvoice(scope, visibility, invoiceId);
    if (!invoice) throw new NotFoundException('Invoice was not found.');
    const [lines, adjustments, attachments, resubmittedBy, original, terms] =
      await Promise.all([
        this.reader.lines(scope, invoice.id),
        this.reader.adjustments(scope, [invoice.id]),
        this.reader.attachments(scope, invoice.id),
        this.reader.findResubmission(scope, invoice.id),
        invoice.resubmitsInvoiceId
          ? this.reader.findById(scope, invoice.resubmitsInvoiceId)
          : Promise.resolve(null),
        this.reader.contractTerms(scope),
      ]);
    const warnings: string[] = [];
    if (
      terms &&
      [EInvoiceStatus.DRAFT, EInvoiceStatus.SUBMITTED].includes(invoice.status)
    ) {
      const before = await this.reader.billedGross(scope, invoice.id);
      const warning = overValueWarning(
        before,
        BigInt(invoice.grossAmountMinor),
        terms.currentValueMinor,
      );
      if (warning) warnings.push(warning);
    }
    const visibleResubmission =
      resubmittedBy &&
      (resubmittedBy.status !== EInvoiceStatus.DRAFT ||
        resubmittedBy.issuedByPartyId === visibility.viewerPartyId)
        ? resubmittedBy
        : null;
    return {
      ...toInvoiceResponse(invoice),
      lines: lines.map(toInvoiceLine),
      adjustments: adjustments.map(toInvoiceAdjustmentLine),
      attachments,
      warnings,
      resubmits: original
        ? {
            id: original.id,
            invoiceNumber: original.invoiceNumber,
            rejectionReason: original.rejectionReason ?? null,
          }
        : null,
      resubmittedBy: visibleResubmission
        ? {
            id: visibleResubmission.id,
            invoiceNumber: visibleResubmission.invoiceNumber,
            status: visibleResubmission.status,
          }
        : null,
    };
  }

  private record(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    invoice: Invoice,
    entry: Pick<ActivityEntryInput, 'action' | 'summary'> &
      Partial<Pick<ActivityEntryInput, 'reason' | 'changes' | 'metadata'>>,
  ): Promise<void> {
    return context.activity.record(scope, {
      ...entry,
      entityType: 'invoice',
      entityId: invoice.id,
      contractId: scope.contractId,
      companyId: actor.member.companyId,
      actorUserId: actor.member.id,
      workspace: 'finance',
      occurredAt: new Date(),
    });
  }
}

function adjustmentRows(
  contract: Contract,
  adjustments: ReturnType<typeof calculateInvoice>['adjustments'],
) {
  return adjustments.map((row) => ({
    adjustmentType: row.adjustmentType,
    description: row.description,
    rateBps: row.rateBps,
    baseAmountMinor: row.baseAmountMinor.toString(),
    amountMinor: row.amountMinor.toString(),
    currencyCode: contract.currencyCode,
  }));
}
