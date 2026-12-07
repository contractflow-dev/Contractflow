"use client";

import { useState, type FormEvent } from "react";
import {
  CONTRACT_GROUP_DESCRIPTION_MAX_LENGTH,
  CONTRACT_GROUP_NAME_MAX_LENGTH,
} from "@contractflow/contracts-schema";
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
import { Input } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import { FormField } from "@/components/forms/form-field";
import { getApiErrorMessage } from "@/lib/apiError";
import { notifySuccess } from "@/lib/notify";
import {
  useCreateContractGroupMutation,
  useUpdateContractGroupMutation,
  type ContractGroup,
} from "@/services/contractGroupsApi";

/**
 * Creates a contract group, or renames one when `group` is given. Only
 * Company Administrators open it; the API enforces that too.
 */
export function ContractGroupDialog({
  companyId,
  group,
  open,
  onOpenChange,
  onCreated,
}: {
  companyId: string;
  group?: Pick<ContractGroup, "id" | "name" | "description">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (group: ContractGroup) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
        {/* Remounted on every open, so it always starts from the group. */}
        {open ? (
          <ContractGroupForm
            companyId={companyId}
            group={group}
            onCreated={onCreated}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ContractGroupForm({
  companyId,
  group,
  onCreated,
  onDone,
}: {
  companyId: string;
  group?: Pick<ContractGroup, "id" | "name" | "description">;
  onCreated?: (group: ContractGroup) => void;
  onDone: () => void;
}) {
  const editing = Boolean(group);
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [nameError, setNameError] = useState<string>();
  const [failure, setFailure] = useState("");
  const [createGroup, createState] = useCreateContractGroupMutation();
  const [updateGroup, updateState] = useUpdateContractGroupMutation();
  const saving = createState.isLoading || updateState.isLoading;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFailure("");
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("Enter a name for the group.");
      return;
    }
    const body = { name: trimmed, description: description.trim() || null };
    try {
      if (group) {
        await updateGroup({ companyId, groupId: group.id, body }).unwrap();
        notifySuccess("Group updated", `${trimmed} is saved.`);
      } else {
        const created = await createGroup({ companyId, body }).unwrap();
        notifySuccess("Group created", `${trimmed} is ready for contracts.`);
        onCreated?.(created);
      }
      onDone();
    } catch (error) {
      setFailure(getApiErrorMessage(error, "Unable to save the group."));
    }
  }

  const title = editing ? "Edit group" : "New contract group";
  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-label={title}
      className="space-y-5"
    >
      <DialogHeader className="pe-8">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          Groups are your company’s own way of organising its contracts, by
          project, site or client. Other companies on the same contracts never
          see them.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <FormField
          id="contract-group-name"
          label="Name"
          required
          error={nameError}
        >
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              maxLength={CONTRACT_GROUP_NAME_MAX_LENGTH}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameError(undefined);
              }}
            />
          )}
        </FormField>
        <FormField id="contract-group-description" label="Description" optional>
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              maxLength={CONTRACT_GROUP_DESCRIPTION_MAX_LENGTH}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </FormField>
      </div>

      {failure ? (
        <Alert variant="destructive">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving} aria-busy={saving || undefined}>
          {saving ? "Saving…" : editing ? "Save Changes" : "Create Group"}
        </Button>
      </DialogFooter>
    </form>
  );
}
