"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { MAX_PAGE_LIMIT } from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Button } from "@workspace/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog";
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select";
import { FormField } from "@/components/forms/form-field";
import { getApiErrorMessage } from "@/lib/apiError";
import { notifySuccess } from "@/lib/notify";
import {
  refreshContractGroups,
  useAssignContractGroupInBatchMutation,
  useGetContractGroupsQuery,
} from "@/services/contractGroupsApi";
import { useAppDispatch } from "@/store/hooks";
import {
  assignInBatches,
  type BatchContract,
  type BatchResult,
} from "../assign-in-batches";
import { CONTRACT_GROUPS_PATH } from "../contract-group-paths";

const plural = (count: number) => `${count} contract${count === 1 ? "" : "s"}`;

/**
 * Adds the chosen contracts to one of the company's groups, one request per
 * contract (the API checks each on its own). Pass `group` to add to that
 * group without asking. Only Company Administrators open it.
 */
export function AddToGroupDialog({
  companyId,
  contracts,
  group,
  open,
  onOpenChange,
  onAdded,
}: {
  companyId: string;
  contracts: readonly BatchContract[];
  /** Adds to this group; otherwise the dialog asks which. */
  group?: { id: string; name: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The contracts that were added, once the batch ends. */
  onAdded?: (contracts: BatchContract[]) => void;
}) {
  const [running, setRunning] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Stays open while the batch runs, so its result is seen.
        if (!running) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
        {/* Remounted on every open, so it always starts afresh. */}
        {open ? (
          <AddToGroupForm
            companyId={companyId}
            contracts={contracts}
            group={group}
            onRunningChange={setRunning}
            onAdded={onAdded}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AddToGroupForm({
  companyId,
  contracts,
  group,
  onRunningChange,
  onAdded,
  onDone,
}: {
  companyId: string;
  contracts: readonly BatchContract[];
  group?: { id: string; name: string };
  onRunningChange: (running: boolean) => void;
  onAdded?: (contracts: BatchContract[]) => void;
  onDone: () => void;
}) {
  const dispatch = useAppDispatch();
  const groups = useGetContractGroupsQuery(
    { companyId, page: 1, limit: MAX_PAGE_LIMIT },
    { skip: Boolean(group) },
  );
  const [assign] = useAssignContractGroupInBatchMutation();
  const [groupId, setGroupId] = useState(group?.id ?? "");
  const [groupError, setGroupError] = useState<string>();
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const options = groups.currentData?.data ?? [];
  const target = group ?? options.find(({ id }) => id === groupId);
  const running = progress !== null && !result;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running) return;
    if (!target) {
      setGroupError("Choose a group.");
      return;
    }
    onRunningChange(true);
    setProgress(0);
    const outcome = await assignInBatches(
      contracts,
      (contract) =>
        assign({
          companyId,
          contractId: contract.id,
          groupId: target.id,
        }).unwrap(),
      {
        describeError: (error) =>
          getApiErrorMessage(error, "It couldn't be added."),
        onProgress: setProgress,
      },
    );
    // One refresh for the whole batch.
    dispatch(refreshContractGroups());
    onRunningChange(false);
    setResult(outcome);
    if (outcome.succeeded.length) {
      onAdded?.(outcome.succeeded);
      if (!outcome.failed.length) {
        notifySuccess(
          "Contracts added",
          `${plural(outcome.succeeded.length)} added to ${target.name}.`,
        );
        onDone();
      }
    }
  }

  if (result) {
    return (
      <div className="space-y-5">
        <DialogHeader className="pe-8">
          <DialogTitle>Some contracts weren’t added</DialogTitle>
          <DialogDescription>
            {result.succeeded.length
              ? `${plural(result.succeeded.length)} added to ${target?.name ?? "the group"}. `
              : ""}
            {plural(result.failed.length)} couldn’t be added.
          </DialogDescription>
        </DialogHeader>
        <ul aria-label="Contracts not added" className="space-y-2 text-sm">
          {result.failed.map(({ contract, message }) => (
            <li key={contract.id} className="rounded-xl border p-3">
              <p className="font-medium break-words">
                {contract.referenceNumber} · {contract.title}
              </p>
              <p className="text-muted-foreground">{message}</p>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" onClick={onDone}>
            Close
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-label="Add to group"
      className="space-y-5"
    >
      <DialogHeader className="pe-8">
        <DialogTitle>
          {group ? `Add to ${group.name}` : "Add to group"}
        </DialogTitle>
        <DialogDescription>
          {plural(contracts.length)} selected. A contract already in another of
          your company’s groups moves to this one; the contracts themselves
          don’t change.
        </DialogDescription>
      </DialogHeader>

      {group ? null : groups.error ? (
        <Alert variant="destructive">
          <AlertDescription>
            {getApiErrorMessage(groups.error, "Unable to load your groups.")}
          </AlertDescription>
        </Alert>
      ) : groups.currentData && !options.length ? (
        <p className="text-sm text-muted-foreground">
          Your company has no groups yet.{" "}
          <Link
            href={CONTRACT_GROUPS_PATH}
            className="text-primary underline-offset-4 hover:underline"
          >
            Create a group
          </Link>{" "}
          first.
        </p>
      ) : (
        <FormField
          id="add-to-group-choice"
          label="Group"
          required
          error={groupError}
        >
          {(control) => (
            <NativeSelect
              {...control}
              value={groupId}
              disabled={!groups.currentData || running}
              onChange={(event) => {
                setGroupId(event.target.value);
                setGroupError(undefined);
              }}
            >
              <NativeSelectOption value="" disabled>
                {groups.currentData ? "Choose a group" : "Loading groups…"}
              </NativeSelectOption>
              {options.map((option) => (
                <NativeSelectOption key={option.id} value={option.id}>
                  {option.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </FormField>
      )}

      {running ? (
        <p role="status" className="text-sm text-muted-foreground">
          {progress} of {contracts.length} done…
        </p>
      ) : null}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={running}
          onClick={onDone}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={running}
          aria-busy={running || undefined}
        >
          {running ? "Adding…" : `Add ${plural(contracts.length)}`}
        </Button>
      </DialogFooter>
    </form>
  );
}
