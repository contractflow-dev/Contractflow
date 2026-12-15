"use client";

import { useCallback } from "react";
import { getApiErrorMessage } from "@/lib/apiError";
import { notifyInfo, notifySuccess, toastManager } from "@/lib/notify";
import {
  refreshContractGroups,
  useAssignContractGroupInBatchMutation,
  useLazyGetContractGroupMembershipQuery,
  useUnassignContractGroupInBatchMutation,
} from "@/services/contractGroupsApi";
import { useAppDispatch } from "@/store/hooks";
import {
  assignInBatches,
  mapInBatches,
  type BatchContract,
  type BatchResult,
} from "./assign-in-batches";

/** The group a contract is in, or null for none. */
export type GroupRef = { id: string; name: string } | null;

/**
 * Each contract's group before a change. A contract whose group couldn't be
 * read is left out, so Undo never guesses where it was.
 */
export type GroupsBefore = ReadonlyMap<string, GroupRef>;

export const pluralContracts = (count: number) =>
  `${count} contract${count === 1 ? "" : "s"}`;

/** Reads the group each contract is in, one request per contract. */
export function useLookUpGroups(companyId: string) {
  const [getMembership] = useLazyGetContractGroupMembershipQuery();
  return useCallback(
    async (contracts: readonly BatchContract[]): Promise<GroupsBefore> => {
      const outcomes = await mapInBatches(contracts, (contract) =>
        getMembership({ companyId, contractId: contract.id }, false).unwrap(),
      );
      const before = new Map<string, GroupRef>();
      contracts.forEach((contract, index) => {
        const outcome = outcomes[index];
        if (outcome.ok) before.set(contract.id, outcome.value.group);
      });
      return before;
    },
    [companyId, getMembership],
  );
}

/**
 * Puts contracts back in the groups they were in, after the toast's Undo.
 * Undo is a new change, so it reports its own result.
 */
export function useUndoGroupChanges(companyId: string) {
  const dispatch = useAppDispatch();
  const [assign] = useAssignContractGroupInBatchMutation();
  const [unassign] = useUnassignContractGroupInBatchMutation();
  return useCallback(
    async (contracts: readonly BatchContract[], before: GroupsBefore) => {
      const known = contracts.filter((contract) => before.has(contract.id));
      const outcome = await assignInBatches(
        known,
        (contract) => {
          const group = before.get(contract.id);
          return group
            ? assign({
                companyId,
                contractId: contract.id,
                groupId: group.id,
              }).unwrap()
            : unassign({ companyId, contractId: contract.id }).unwrap();
        },
        {
          describeError: (error) =>
            getApiErrorMessage(error, "It couldn't be put back."),
        },
      );
      dispatch(refreshContractGroups());
      reportUndo(outcome);
    },
    [assign, companyId, dispatch, unassign],
  );
}

function reportUndo(outcome: BatchResult) {
  if (!outcome.failed.length) {
    notifySuccess(
      "Change undone",
      `${pluralContracts(outcome.succeeded.length)} back in ${
        outcome.succeeded.length === 1 ? "its" : "their"
      } earlier group.`,
    );
    return;
  }
  reportFailures("Undo didn’t finish", outcome);
}

/**
 * Reports contracts a batch couldn't change, naming each one, beside any it
 * did change. Errors stay until dismissed.
 */
export function reportFailures(title: string, outcome: BatchResult) {
  const named = outcome.failed
    .slice(0, 3)
    .map(({ contract, message }) => `${contract.referenceNumber}: ${message}`);
  const more = outcome.failed.length - named.length;
  toastManager.add({
    type: "error",
    title,
    description: [
      outcome.succeeded.length
        ? `${pluralContracts(outcome.succeeded.length)} done.`
        : "",
      `${pluralContracts(outcome.failed.length)} not:`,
      named.join("; ") + (more > 0 ? `; and ${more} more.` : "."),
    ]
      .filter(Boolean)
      .join(" "),
    priority: "high",
    timeout: 0,
  });
}

/**
 * Takes contracts out of their groups at once, with Undo; removing is
 * routine and reversible, so nothing asks first. Contracts in no group are
 * left alone. Resolves to the contracts that came out of a group.
 */
export function useRemoveFromGroups(companyId: string) {
  const dispatch = useAppDispatch();
  const lookUp = useLookUpGroups(companyId);
  const undo = useUndoGroupChanges(companyId);
  const [unassign] = useUnassignContractGroupInBatchMutation();
  return useCallback(
    async (
      contracts: readonly BatchContract[],
      onProgress?: (done: number, total: number) => void,
    ): Promise<BatchContract[]> => {
      const before = await lookUp(contracts);
      // A contract whose group couldn't be read is still removed; it just
      // can't be put back by Undo.
      const grouped = contracts.filter(
        (contract) => before.get(contract.id) !== null,
      );
      const outside = contracts.length - grouped.length;
      if (!grouped.length) {
        notifyInfo(
          "Nothing to remove",
          contracts.length === 1
            ? "This contract isn’t in a group."
            : "None of these contracts is in a group.",
        );
        return [];
      }
      const outcome = await assignInBatches(
        grouped,
        (contract) => unassign({ companyId, contractId: contract.id }).unwrap(),
        {
          describeError: (error) =>
            getApiErrorMessage(error, "It couldn't be removed."),
          onProgress: (done) => onProgress?.(done, grouped.length),
        },
      );
      dispatch(refreshContractGroups());
      if (outcome.failed.length) {
        reportFailures("Some contracts weren’t removed", outcome);
      }
      if (outcome.succeeded.length) {
        const removed = outcome.succeeded;
        notifySuccess(
          "Removed from groups",
          [
            `${pluralContracts(removed.length)} removed from ${
              removed.length === 1 ? "its group" : "their groups"
            }.`,
            outside
              ? `${pluralContracts(outside)} ${
                  outside === 1 ? "wasn’t" : "weren’t"
                } in a group.`
              : "",
          ]
            .filter(Boolean)
            .join(" "),
          {
            action: {
              label: "Undo",
              onClick: () => void undo(removed, before),
            },
          },
        );
      }
      return outcome.succeeded;
    },
    [companyId, dispatch, lookUp, unassign, undo],
  );
}
