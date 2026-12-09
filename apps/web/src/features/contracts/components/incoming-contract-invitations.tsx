"use client";

import { useState } from "react";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { ListFrame, ListItem } from "@/components/data-table/data-list";
import { DataTableError } from "@/components/data-table/data-table";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import { CONTRACT_INVITATIONS_ANCHOR } from "@/features/companies/components/company-notification-bell";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatDate, humanizeEnumValue } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import {
  useGetIncomingContractInvitationsQuery,
  useRespondToIncomingContractInvitationMutation,
  type IncomingContractInvitation,
} from "@/services/contractApi";

type Decision = "accept" | "reject";

/**
 * Invitations for this company to join other companies' contracts, answered
 * here instead of only from the email link. Shown to Company Administrators,
 * who are the only ones the API lets answer. Renders nothing when there are
 * none.
 */
export function IncomingContractInvitations({
  companyId,
}: {
  companyId: string;
}) {
  const timeZone = useUserTimeZone();
  const invitations = useGetIncomingContractInvitationsQuery({ companyId });
  const [answering, setAnswering] = useState<{
    invitation: IncomingContractInvitation;
    decision: Decision;
  } | null>(null);
  const [respond, state] = useRespondToIncomingContractInvitationMutation();

  if (invitations.error) {
    return (
      <DataTableError
        message={getApiErrorMessage(
          invitations.error,
          "Unable to load invitations to contracts.",
        )}
        onRetry={() => void invitations.refetch()}
      />
    );
  }
  const list = invitations.currentData ?? [];
  if (!list.length) return null;

  const close = () => {
    state.reset();
    setAnswering(null);
  };

  return (
    // The notification bell links here.
    <Card id={CONTRACT_INVITATIONS_ANCHOR} className="scroll-mt-20">
      <CardHeader>
        <CardTitle>
          <h2>Invitations to contracts</h2>
        </CardTitle>
        <CardDescription>
          Other companies have invited yours to join their contracts. Accepting
          adds your company as a party; you then assign contract roles to your
          team.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ListFrame>
          {list.map((invitation) => (
            <ListItem
              key={invitation.id}
              title={invitation.contractTitle}
              description={
                <>
                  {invitation.contractReference} · from{" "}
                  {invitation.invitingCompanyName} · as{" "}
                  {humanizeEnumValue(invitation.partyType)}
                </>
              }
              meta={`Expires ${formatDate(invitation.expiresAt, { timeZone })}`}
              actions={
                <>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Decline the invitation to ${invitation.contractTitle}`}
                    onClick={() =>
                      setAnswering({ invitation, decision: "reject" })
                    }
                  >
                    Decline
                  </Button>
                  <Button
                    type="button"
                    aria-label={`Accept the invitation to ${invitation.contractTitle}`}
                    onClick={() =>
                      setAnswering({ invitation, decision: "accept" })
                    }
                  >
                    Accept
                  </Button>
                </>
              }
            />
          ))}
        </ListFrame>
      </CardContent>
      <ConfirmDialog
        open={answering !== null}
        title={
          answering?.decision === "accept"
            ? "Join this contract?"
            : "Decline this invitation?"
        }
        description={
          answering
            ? answering.decision === "accept"
              ? `Your company will join “${answering.invitation.contractTitle}” as ${humanizeEnumValue(answering.invitation.partyType).toLowerCase()}. ${answering.invitation.invitingCompanyName} will be told.`
              : `${answering.invitation.invitingCompanyName} will be told that your company declined. To join later, they'll need to invite you again.`
            : ""
        }
        error={
          state.error
            ? getApiErrorMessage(state.error, "Your answer couldn't be saved.")
            : undefined
        }
        confirmLabel={
          answering?.decision === "accept"
            ? "Join contract"
            : "Decline invitation"
        }
        pendingLabel="Saving…"
        isPending={state.isLoading}
        destructive={answering?.decision === "reject"}
        onCancel={close}
        onConfirm={() => {
          if (!answering) return;
          const { invitation, decision } = answering;
          void respond({ companyId, invitationId: invitation.id, decision })
            .unwrap()
            .then(() => {
              notifySuccess(
                decision === "accept"
                  ? "Contract joined"
                  : "Invitation declined",
                invitation.contractTitle,
              );
              close();
            })
            .catch(() => {
              // Shown in the dialog through `state.error`.
            });
        }}
      />
    </Card>
  );
}
