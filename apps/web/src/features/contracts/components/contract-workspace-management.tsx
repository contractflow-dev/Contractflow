"use client";

import type { AssignableContractWorkspace } from "@contractflow/contracts-schema";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import { getApiErrorMessage } from "@/lib/apiError";
import { notifySuccess } from "@/lib/notify";
import {
  useGetContractWorkspaceRemovalImpactQuery,
  useRemoveContractWorkspaceMutation,
} from "@/services/contractApi";
import { workspaceMeta } from "../contract-workspaces";

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Confirms removing a workspace, saying what it ends: the API's current
 * counts of roles and invitations in it, across every party.
 */
export function RemoveWorkspaceDialog({
  companyId,
  contractId,
  contractReference,
  workspace,
  onClose,
}: {
  companyId: string;
  contractId: string;
  contractReference: string;
  workspace: AssignableContractWorkspace;
  onClose: () => void;
}) {
  const query = { companyId, contractId, workspace };
  const impact = useGetContractWorkspaceRemovalImpactQuery(query, {
    refetchOnMountOrArgChange: true,
  });
  const [removeWorkspace, removeState] = useRemoveContractWorkspaceMutation();
  const label = workspaceMeta(workspace).label;
  const counts = impact.currentData;

  const consequences = counts
    ? counts.activeRoleAssignmentCount === 0 &&
      counts.pendingRoleInvitationCount === 0
      ? "Nobody holds a role in it and no role invitations are pending."
      : [
          counts.activeRoleAssignmentCount
            ? `${plural(counts.activeRoleAssignmentCount, "contract role")}${
                counts.workspaceAdminCount
                  ? `, including ${plural(counts.workspaceAdminCount, "workspace administrator")},`
                  : ""
              } will be revoked`
            : null,
          counts.pendingRoleInvitationCount
            ? `${plural(counts.pendingRoleInvitationCount, "pending role invitation")} will be revoked`
            : null,
        ]
          .filter(Boolean)
          .join(" and ") +
        ", for every company on the contract. Those people lose access straight away."
    : null;

  return (
    <ConfirmDialog
      open
      title={`Remove the ${label} workspace?`}
      description={
        <span className="space-y-2">
          <span className="block">
            {label} will be removed from {contractReference}.{" "}
            {impact.isFetching
              ? "Checking who has access…"
              : impact.error
                ? getApiErrorMessage(
                    impact.error,
                    "We couldn't check who has access to it.",
                  )
                : consequences}
          </span>
          <span className="block">
            Revoked roles and the workspace&apos;s records, documents and
            history are kept. Adding the workspace again gives nobody access
            back: roles must be assigned again.
          </span>
        </span>
      }
      error={
        removeState.error
          ? getApiErrorMessage(
              removeState.error,
              "The workspace couldn't be removed.",
            )
          : undefined
      }
      confirmLabel="Remove workspace"
      pendingLabel="Removing…"
      // Not until the impact is known, so the user confirms what it ends.
      confirmDisabled={!counts}
      isPending={removeState.isLoading}
      destructive
      onCancel={onClose}
      onConfirm={() => {
        void removeWorkspace(query)
          .unwrap()
          .then(() => {
            notifySuccess(
              `${label} workspace removed`,
              counts?.activeRoleAssignmentCount
                ? `${plural(counts.activeRoleAssignmentCount, "contract role")} revoked.`
                : undefined,
            );
            onClose();
          })
          .catch(() => {
            // Shown in the dialog through `removeState.error`.
          });
      }}
    />
  );
}
