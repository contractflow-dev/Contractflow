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
  useAssignContractGroupMutation,
  useGetContractGroupMembershipQuery,
  useGetContractGroupsQuery,
  useUnassignContractGroupMutation,
} from "@/services/contractGroupsApi";
import {
  CONTRACT_GROUPS_PATH,
  contractGroupHref,
} from "../contract-group-paths";

/**
 * The group this contract is in for the reader's company, under the
 * contract's title. Company Administrators can move it to another group or
 * take it out; the API enforces that.
 */
export function ContractGroupField({
  companyId,
  contractId,
  canManage,
}: {
  companyId: string;
  contractId: string;
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { currentData } = useGetContractGroupMembershipQuery({
    companyId,
    contractId,
  });
  // Nothing to show until it loads, or when it can't (the contract page
  // reports its own errors).
  if (!currentData) return null;
  const group = currentData.group;

  return (
    // Spaced by its parent: no outer margin of its own.
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="text-muted-foreground">Group:</span>
      {group && canManage ? (
        <Link
          href={contractGroupHref(group.id)}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {group.name}
        </Link>
      ) : group ? (
        // Only Company Administrators may open a group's overview.
        <span className="font-medium">{group.name}</span>
      ) : (
        <span>Not in a group</span>
      )}
      {canManage ? (
        <>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-1"
            onClick={() => setOpen(true)}
          >
            {group ? "Change group" : "Add to group"}
          </Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
              {open ? (
                <MoveToGroupForm
                  companyId={companyId}
                  contractId={contractId}
                  currentGroupId={group?.id ?? null}
                  onDone={() => setOpen(false)}
                />
              ) : null}
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}

function MoveToGroupForm({
  companyId,
  contractId,
  currentGroupId,
  onDone,
}: {
  companyId: string;
  contractId: string;
  currentGroupId: string | null;
  onDone: () => void;
}) {
  const groups = useGetContractGroupsQuery({
    companyId,
    page: 1,
    limit: MAX_PAGE_LIMIT,
  });
  const [groupId, setGroupId] = useState(currentGroupId ?? "");
  const [failure, setFailure] = useState("");
  const [assign, assignState] = useAssignContractGroupMutation();
  const [unassign, unassignState] = useUnassignContractGroupMutation();
  const busy = assignState.isLoading || unassignState.isLoading;
  const options = groups.currentData?.data ?? [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !groupId) return;
    setFailure("");
    try {
      const { group } = await assign({
        companyId,
        contractId,
        groupId,
      }).unwrap();
      notifySuccess(
        "Group saved",
        group ? `The contract is now in ${group.name}.` : undefined,
      );
      onDone();
    } catch (error) {
      setFailure(getApiErrorMessage(error, "Unable to move the contract."));
    }
  }

  async function remove() {
    if (busy) return;
    setFailure("");
    try {
      await unassign({ companyId, contractId }).unwrap();
      notifySuccess("Removed from group", "The contract is now ungrouped.");
      onDone();
    } catch (error) {
      setFailure(
        getApiErrorMessage(
          error,
          "Unable to take the contract out of its group.",
        ),
      );
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-label="Contract group"
      className="space-y-5"
    >
      <DialogHeader className="pe-8">
        <DialogTitle>Contract group</DialogTitle>
        <DialogDescription>
          A contract is in at most one of your company’s groups. Choosing
          another group moves it there.
        </DialogDescription>
      </DialogHeader>

      {groups.error ? (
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
        <FormField id="contract-group-choice" label="Group" required>
          {(control) => (
            <NativeSelect
              {...control}
              value={groupId}
              disabled={!groups.currentData}
              onChange={(event) => setGroupId(event.target.value)}
            >
              <NativeSelectOption value="" disabled>
                {groups.currentData ? "Choose a group" : "Loading groups…"}
              </NativeSelectOption>
              {options.map((group) => (
                <NativeSelectOption key={group.id} value={group.id}>
                  {group.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </FormField>
      )}

      {failure ? (
        <Alert variant="destructive">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter className="sm:justify-between">
        {currentGroupId ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void remove()}
          >
            {unassignState.isLoading ? "Removing…" : "Remove from Group"}
          </Button>
        ) : (
          <span />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={busy || !groupId || groupId === currentGroupId}
            aria-busy={assignState.isLoading || undefined}
          >
            {assignState.isLoading ? "Saving…" : "Save"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
