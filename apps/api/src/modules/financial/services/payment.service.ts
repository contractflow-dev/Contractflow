import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EClientContractRole,
  EContractStatus,
  EInvoiceStatus,
  EPartyType,
  EPaymentStatus,
  type ContractRole,
  type IPaginatedResponse,
  type Payment as PaymentResponse,
  type PaymentListQuery,
  type RecordPaymentRequest,
} from '@contractflow/contracts-schema';
import type { ActivityEntryInput } from '../../../common/application/activity-entry';
import {
  pageOffset,
  toPaginatedResponse,
} from '../../../common/application/pagination';
import type { IPageQuery } from '../../../common/application/pagination.interface';
import type { IContractCompanyScope } from '../../../common/database/repositories/contract-scope.interface';
import { toDateOnly } from '../../../common/dto/response-values';
import type { ContractParty } from '../../contract/entities/contract-party.entity';
import { ContractAccessService } from '../../contract/services/contract-access.service';
import { dayInTimeZone } from '../../delivery/services/milestone-workflow.rules';
import type { CompanyUser } from '../../identity/entities/company-user.entity';
import { toPaymentResponse } from '../dto/payment-response.dto';
import type { Invoice } from '../entities/invoice.entity';
import type { Payment } from '../entities/payment.entity';
import {
  INVOICE_READER,
  INVOICE_UNIT_OF_WORK,
  type IInvoiceContext,
  type IInvoiceReader,
  type IInvoiceUnitOfWork,
} from '../interface/invoice-persistence.interface';
import type { IPaymentVisibility } from '../repositories/payment.repository';
import { paymentReference, settle } from './payment.rules';

export interface PaymentCaller {
  userId: string;
  companyId: string;
  contractId: string;
}

type Scope = IContractCompanyScope;

interface Actor {
  member: CompanyUser;
  party: ContractParty;
}

const OFFICER_OR_DIRECTOR: readonly ContractRole[] = [
  EClientContractRole.FINANCE_OFFICER,
  EClientContractRole.FINANCE_DIRECTOR,
];
const DIRECTOR: readonly ContractRole[] = [
  EClientContractRole.FINANCE_DIRECTOR,
];

/** A certified invoice can be paid on any contract that isn't a draft. */
const PAYING_STATUSES: readonly EContractStatus[] = [
  EContractStatus.ACTIVE,
  EContractStatus.SUSPENDED,
  EContractStatus.DEFECTS_LIABILITY,
  EContractStatus.COMPLETED,
];

/** Invoices that can take another payment. */
const PAYABLE_INVOICE: readonly EInvoiceStatus[] = [
  EInvoiceStatus.CERTIFIED,
  EInvoiceStatus.PARTIALLY_PAID,
];

/**
 * Payments (decisions of 30 November 2026). The client's Finance Officer or
 * Finance Director records a payment against a certified invoice, within
 * what the invoice's open payments leave of its net payable. A Finance
 * Director other than the recorder approves or rejects it. The contractor's
 * Finance Officer or Director then confirms receipt, and only then does the
 * invoice's amount paid move (partly paid, then paid). The recorder can
 * cancel a payment until it is decided. Payments are in the invoice's
 * currency. Retries with the same idempotency key return the same payment.
 *
 * Access: Finance workspace roles through `ContractAccessService.authorize`,
 * then the exact finance role on the right side inside the transaction.
 */
@Injectable()
export class PaymentService {
  constructor(
    private readonly access: ContractAccessService,
    @Inject(INVOICE_UNIT_OF_WORK)
    private readonly unitOfWork: IInvoiceUnitOfWork,
    @Inject(INVOICE_READER) private readonly reader: IInvoiceReader,
  ) {}

  // --- Reads -------------------------------------------------------------------

  async list(
    caller: PaymentCaller,
    query: PaymentListQuery & IPageQuery,
  ): Promise<IPaginatedResponse<PaymentResponse>> {
    const { scope, visibility } = await this.authorizeReader(caller);
    const page = await this.reader.listPayments(
      scope,
      visibility,
      { status: query.status, invoiceId: query.invoiceId },
      { skip: pageOffset(query), take: query.limit },
    );
    return toPaginatedResponse(
      {
        items: page.items.map((payment) =>
          toPaymentResponse(payment, payment.invoiceNumber),
        ),
        total: page.total,
      },
      query,
    );
  }

  async get(
    caller: PaymentCaller,
    paymentId: string,
  ): Promise<PaymentResponse> {
    const { scope, visibility } = await this.authorizeReader(caller);
    return this.view(scope, visibility, paymentId);
  }

  // --- The client's finance role -----------------------------------------------

  async record(
    caller: PaymentCaller,
    request: RecordPaymentRequest,
  ): Promise<PaymentResponse> {
    const scope = await this.authorizeFinance(caller);
    const amount = BigInt(request.amountMinor);
    if (amount <= 0n)
      throw new BadRequestException('A payment must be more than zero.');
    const id = await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDING,
        OFFICER_OR_DIRECTOR,
        'Only the client’s Finance Officer or Finance Director can record a payment.',
      );
      const contract = await this.lockContract(context, scope, actor, 'update');
      const retried = await context.payments.findByIdempotencyKey(
        scope,
        request.idempotencyKey,
      );
      if (retried) {
        if (
          retried.recordedById !== actor.member.id ||
          retried.invoiceId !== request.invoiceId ||
          retried.amountMinor !== amount.toString()
        ) {
          throw new ConflictException(
            'That idempotency key was already used for another payment.',
          );
        }
        return retried.id;
      }
      const invoice = await this.lockPayableInvoice(
        context,
        scope,
        actor,
        request.invoiceId,
      );
      const open = await context.payments.openTotalForInvoice(
        scope,
        invoice.id,
      );
      const left = BigInt(invoice.netPayableMinor) - open;
      if (amount > left) {
        throw new BadRequestException(
          left > 0n
            ? `That is more than is left to pay on ${invoice.invoiceNumber} once its other payments are counted.`
            : `${invoice.invoiceNumber} has payments covering all of it already.`,
        );
      }
      const today = dayInTimeZone(new Date(), contract.timezone);
      if (request.paymentDate > today)
        throw new BadRequestException('A payment date can’t be in the future.');
      if (
        invoice.issueDate &&
        request.paymentDate < toDateOnly(invoice.issueDate)
      ) {
        throw new BadRequestException(
          'A payment date can’t be before the invoice was issued.',
        );
      }
      const sequence = await context.payments.nextSequence(scope);
      const payment = await context.payments.append(scope, {
        invoiceId: invoice.id,
        sequence,
        paymentReference: paymentReference(sequence),
        idempotencyKey: request.idempotencyKey,
        amountMinor: amount.toString(),
        currencyCode: invoice.currencyCode,
        invoiceAmountMinor: amount.toString(),
        invoiceCurrencyCode: invoice.currencyCode,
        fxBaseCurrencyCode: null,
        fxRateMicro: null,
        fxRateSource: null,
        fxRateAt: null,
        paymentMethod: request.paymentMethod,
        status: EPaymentStatus.PENDING_APPROVAL,
        paymentDate: request.paymentDate,
        externalReference: request.externalReference?.trim() || null,
        notes: request.notes?.trim() || null,
        recordedAt: new Date(),
        recordedById: actor.member.id,
      });
      await this.log(context, scope, actor, payment, invoice, {
        action: 'payment.recorded',
        summary: `Recorded payment ${payment.paymentReference} against invoice ${invoice.invoiceNumber}.`,
        metadata: { amountMinor: payment.amountMinor },
      });
      return payment.id;
    });
    return this.view(scope, await this.visibilityFor(scope), id);
  }

  async approve(
    caller: PaymentCaller,
    paymentId: string,
  ): Promise<PaymentResponse> {
    return this.decide(caller, paymentId, null);
  }

  async reject(
    caller: PaymentCaller,
    paymentId: string,
    reason: string,
  ): Promise<PaymentResponse> {
    const why = reason.trim();
    if (!why)
      throw new BadRequestException('Give a reason for rejecting the payment.');
    return this.decide(caller, paymentId, why);
  }

  async cancel(
    caller: PaymentCaller,
    paymentId: string,
  ): Promise<PaymentResponse> {
    const scope = await this.authorizeFinance(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDING,
        OFFICER_OR_DIRECTOR,
        'Only the client’s Finance Officer or Finance Director can cancel a payment.',
      );
      await this.lockContract(context, scope, actor, 'share');
      const payment = await this.lockPending(context, scope, actor, paymentId);
      if (payment.recordedById !== actor.member.id) {
        throw new ForbiddenException(
          'Only the person who recorded a payment can cancel it.',
        );
      }
      const updated = await context.payments.update(scope, payment.id, {
        status: EPaymentStatus.CANCELLED,
        cancelledAt: new Date(),
        cancelledById: actor.member.id,
      });
      await this.log(context, scope, actor, updated, null, {
        action: 'payment.cancelled',
        summary: `Cancelled payment ${updated.paymentReference}.`,
        changes: {
          before: { status: payment.status },
          after: { status: updated.status },
        },
      });
    });
    return this.view(scope, await this.visibilityFor(scope), paymentId);
  }

  // --- The contractor's finance role -------------------------------------------

  async confirmReceipt(
    caller: PaymentCaller,
    paymentId: string,
  ): Promise<PaymentResponse> {
    const scope = await this.authorizeFinance(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDED,
        OFFICER_OR_DIRECTOR,
        'Only the contractor’s Finance Officer or Finance Director can confirm receiving a payment.',
      );
      await this.lockContract(context, scope, actor, 'share');
      const payment = await context.payments.findForUpdate(scope, paymentId);
      const invoice = payment
        ? await context.invoices.findForUpdate(scope, payment.invoiceId)
        : null;
      if (
        !payment ||
        !invoice ||
        invoice.issuedByPartyId !== actor.party.id ||
        ![EPaymentStatus.APPROVED, EPaymentStatus.RECEIVED].includes(
          payment.status,
        )
      ) {
        throw new NotFoundException('Payment was not found.');
      }
      if (payment.status !== EPaymentStatus.APPROVED) {
        throw new ConflictException(
          'This payment’s receipt is already confirmed.',
        );
      }
      const updated = await context.payments.update(scope, payment.id, {
        status: EPaymentStatus.RECEIVED,
        receiptConfirmedAt: new Date(),
        receiptConfirmedById: actor.member.id,
      });
      const paid = settle(
        BigInt(invoice.amountPaidMinor),
        BigInt(payment.amountMinor),
        BigInt(invoice.netPayableMinor),
      );
      const settled = await context.invoices.update(scope, invoice.id, {
        amountPaidMinor: paid.amountPaidMinor.toString(),
        status: paid.status,
      });
      await this.log(context, scope, actor, updated, invoice, {
        action: 'payment.receipt_confirmed',
        summary: `Confirmed receiving payment ${updated.paymentReference} for invoice ${invoice.invoiceNumber}.`,
        changes: {
          before: {
            status: payment.status,
            invoiceStatus: invoice.status,
            amountPaidMinor: invoice.amountPaidMinor,
          },
          after: {
            status: updated.status,
            invoiceStatus: settled.status,
            amountPaidMinor: settled.amountPaidMinor,
          },
        },
      });
    });
    return this.view(scope, await this.visibilityFor(scope), paymentId);
  }

  // --- Helpers ------------------------------------------------------------------

  /** Approves (no reason) or rejects (with one): a Director, not the recorder. */
  private async decide(
    caller: PaymentCaller,
    paymentId: string,
    rejection: string | null,
  ): Promise<PaymentResponse> {
    const scope = await this.authorizeFinance(caller);
    await this.unitOfWork.execute(async (context) => {
      const actor = await this.requireRole(
        context,
        scope,
        caller,
        EPartyType.AWARDING,
        DIRECTOR,
        `Only the client’s Finance Director can ${rejection ? 'reject' : 'approve'} a payment.`,
      );
      await this.lockContract(context, scope, actor, 'share');
      const payment = await this.lockPending(context, scope, actor, paymentId);
      if (payment.recordedById === actor.member.id) {
        throw new ForbiddenException(
          'A payment you recorded needs another Finance Director’s decision.',
        );
      }
      const now = new Date();
      const updated = await context.payments.update(
        scope,
        payment.id,
        rejection
          ? {
              status: EPaymentStatus.REJECTED,
              rejectedAt: now,
              rejectedById: actor.member.id,
              rejectionReason: rejection,
            }
          : {
              status: EPaymentStatus.APPROVED,
              approvedAt: now,
              approvedById: actor.member.id,
            },
      );
      await this.log(context, scope, actor, updated, null, {
        action: rejection ? 'payment.rejected' : 'payment.approved',
        summary: `${rejection ? 'Rejected' : 'Approved'} payment ${updated.paymentReference}.`,
        reason: rejection,
        changes: {
          before: { status: payment.status },
          after: { status: updated.status },
        },
      });
    });
    return this.view(scope, await this.visibilityFor(scope), paymentId);
  }

  private async authorizeFinance(caller: PaymentCaller): Promise<Scope> {
    const scope = await this.access.authorize(
      caller.userId,
      caller.companyId,
      caller.contractId,
      'finance',
    );
    return { contractId: scope.contractId, companyId: scope.companyId };
  }

  private async authorizeReader(caller: PaymentCaller) {
    const scope = await this.authorizeFinance(caller);
    return { scope, visibility: await this.visibilityFor(scope) };
  }

  private async visibilityFor(scope: Scope): Promise<IPaymentVisibility> {
    return { viewerPartyId: await this.reader.ownPartyId(scope) };
  }

  private async requireRole(
    context: IInvoiceContext,
    scope: Scope,
    caller: PaymentCaller,
    side: EPartyType,
    roles: readonly ContractRole[],
    refusal: string,
  ): Promise<Actor> {
    const member = await context.memberships.findActiveForUpdate(
      scope,
      caller.userId,
    );
    if (!member)
      throw new ForbiddenException('Active company membership is required.');
    const party = await context.parties.findOwnForShare(scope);
    if (!party) throw new NotFoundException('Contract was not found.');
    if (party.partyType === side) {
      for (const role of roles) {
        if (
          await context.roleAssignments.hasActiveRoleForShare(
            scope,
            member.id,
            party.id,
            role,
          )
        ) {
          return { member, party };
        }
      }
    }
    throw new ForbiddenException(refusal);
  }

  private async lockContract(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    mode: 'share' | 'update',
  ) {
    const contract = await context.contracts.findActiveForLock(
      scope,
      actor.member.id,
      mode,
    );
    if (!contract)
      throw new ConflictException(
        'This contract is archived; its payments can’t change.',
      );
    if (!PAYING_STATUSES.includes(contract.status)) {
      throw new ConflictException(
        `Payments can’t be made while the contract is ${contract.status.replace(/_/g, ' ')}.`,
      );
    }
    return contract;
  }

  private async lockPayableInvoice(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    invoiceId: string,
  ): Promise<Invoice> {
    const invoice = await context.invoices.findForUpdate(scope, invoiceId);
    if (
      !invoice ||
      invoice.billedToPartyId !== actor.party.id ||
      invoice.status === EInvoiceStatus.DRAFT
    ) {
      throw new NotFoundException('Invoice was not found.');
    }
    if (!PAYABLE_INVOICE.includes(invoice.status)) {
      throw new ConflictException(
        invoice.status === EInvoiceStatus.PAID
          ? `${invoice.invoiceNumber} is paid.`
          : `${invoice.invoiceNumber} must be certified before it can be paid.`,
      );
    }
    return invoice;
  }

  private async lockPending(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    paymentId: string,
  ): Promise<Payment> {
    const payment = await context.payments.findForUpdate(scope, paymentId);
    const invoice = payment
      ? await context.invoices.findForUpdate(scope, payment.invoiceId)
      : null;
    if (!payment || !invoice || invoice.billedToPartyId !== actor.party.id) {
      throw new NotFoundException('Payment was not found.');
    }
    if (payment.status !== EPaymentStatus.PENDING_APPROVAL) {
      throw new ConflictException(
        `This payment is ${payment.status.replace(/_/g, ' ')}; it can’t be decided or cancelled again.`,
      );
    }
    return payment;
  }

  private async view(
    scope: Scope,
    visibility: IPaymentVisibility,
    paymentId: string,
  ): Promise<PaymentResponse> {
    const payment = await this.reader.findPayment(scope, visibility, paymentId);
    if (!payment) throw new NotFoundException('Payment was not found.');
    return toPaymentResponse(payment, payment.invoiceNumber);
  }

  private log(
    context: IInvoiceContext,
    scope: Scope,
    actor: Actor,
    payment: Payment,
    invoice: Invoice | null,
    entry: Pick<ActivityEntryInput, 'action' | 'summary'> &
      Partial<Pick<ActivityEntryInput, 'reason' | 'changes' | 'metadata'>>,
  ): Promise<void> {
    return context.activity.record(scope, {
      ...entry,
      metadata: {
        ...entry.metadata,
        invoiceId: payment.invoiceId,
        ...(invoice ? { invoiceNumber: invoice.invoiceNumber } : {}),
      },
      entityType: 'payment',
      entityId: payment.id,
      contractId: scope.contractId,
      companyId: actor.member.companyId,
      actorUserId: actor.member.id,
      workspace: 'finance',
      occurredAt: new Date(),
    });
  }
}
