import type { MinorAmount } from "../../../common/money/minor-amount.js";
import type {
  EContractStatus,
  EPartyType,
} from "../../contract/enums/contract.enum.js";
import type { ECurrencyCode } from "../../identity/enums/identity.enum.js";

/** The longest group name the API accepts. */
export const CONTRACT_GROUP_NAME_MAX_LENGTH = 120;
/** The longest group description the API accepts. */
export const CONTRACT_GROUP_DESCRIPTION_MAX_LENGTH = 1000;

/**
 * A company's own grouping of the contracts it is party to. Only that
 * company sees it; another party to the same contracts groups them its own
 * way.
 */
export interface ContractGroup {
  id: string;
  name: string;
  description: string | null;
  /** Contracts in the group that the reader may see (archived ones excluded). */
  contractCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateContractGroupRequest {
  name: string;
  description?: string | null;
}

export interface UpdateContractGroupRequest {
  name?: string;
  description?: string | null;
}

/** Puts the header contract in a group, moving it out of any other. */
export interface AssignContractGroupRequest {
  groupId: string;
}

/** The group a contract is in, for the header company. */
export interface ContractGroupMembership {
  group: { id: string; name: string } | null;
}

/**
 * Financial totals on one side of the company's contracts, in one currency.
 *
 * - `contractValueMinor`: the contracts' current value.
 * - `invoicedMinor`: net payable of invoices submitted or later.
 * - `approvedMinor`: payments approved but not yet confirmed received.
 * - `paidMinor`: payments confirmed received.
 * - `outstandingMinor`: what certified invoices still owe.
 */
export interface ContractGroupFinancials {
  contractCount: number;
  contractValueMinor: MinorAmount;
  invoicedMinor: MinorAmount;
  approvedMinor: MinorAmount;
  paidMinor: MinorAmount;
  outstandingMinor: MinorAmount;
}

/**
 * A group's financial totals in one currency, split by the company's side:
 * `awarding` is work the company awarded (amounts it pays out), `awarded` is
 * work awarded to it (amounts it receives). Currencies are never added together.
 */
export interface ContractGroupCurrencyTotals {
  currencyCode: ECurrencyCode;
  awarding: ContractGroupFinancials;
  awarded: ContractGroupFinancials;
}

export interface ContractGroupStatusCount {
  status: EContractStatus;
  count: number;
}

/** The overview of one group, over the contracts the reader may see. */
export interface ContractGroupOverview {
  group: ContractGroup;
  statusCounts: ContractGroupStatusCount[];
  totals: ContractGroupCurrencyTotals[];
}

/** One contract in a group's table. Amounts are in `currencyCode`. */
export interface ContractGroupContract {
  id: string;
  referenceNumber: string;
  title: string;
  status: EContractStatus;
  /** The company's side on the contract. */
  partyType: EPartyType;
  currencyCode: ECurrencyCode;
  currentValueMinor: MinorAmount;
  /** Received payments: paid out when awarding, received when awarded. */
  paidMinor: MinorAmount;
}
