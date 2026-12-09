"use client";

import Link from "next/link";
import { useState } from "react";
import { RiArrowLeftLine } from "@remixicon/react";
import {
  EContractVariationStatus,
  EVariationDecision,
} from "@contractflow/contracts-schema";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Textarea } from "@workspace/ui/components/textarea";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import { FormField } from "@/components/forms/form-field";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import { formatMoneyMinor } from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useGetContractByIdQuery } from "@/services/contractApi";
import {
  useCreateVariationApprovalDownloadUrlMutation,
  useDecideVariationApprovalMutation,
  useGetVariationApprovalHistoryQuery,
  useGetVariationApprovalQuery,
  useGetVariationApprovalsQuery,
  type ContractVariation,
} from "@/services/variationsApi";
import {
  VariationRecord,
  VariationStatus,
  VariationTimeline,
  formatAmountChange,
} from "../project/variation-record";
import { formatDays } from "../project/variation-rules";

export function variationApprovalsHref(
  contractId: string,
  variationId?: string,
) {
  return `/dashboards/contracts/${contractId}/variation-approvals${variationId ? `/${variationId}` : ""}`;
}

/**
 * On the contract's overview, for a Company Administrator of the client
 * company: the variations waiting for their second approval. Hidden when
 * there are none, or when the API doesn't let the viewer give it.
 */
export function VariationApprovalsCard({
  companyId,
  contractId,
}: {
  companyId: string;
  contractId: string;
}) {
  const pending = useGetVariationApprovalsQuery({
    companyId,
    contractId,
    page: 1,
    limit: 5,
    status: EContractVariationStatus.PENDING_SECOND_APPROVAL,
  });
  const rows = pending.currentData?.data ?? [];
  if (pending.error || !rows.length) return null;
  const total = pending.currentData?.meta.totalItems ?? rows.length;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Variations awaiting your approval</h2>
        </CardTitle>
        <CardDescription>
          {total} variation{total === 1 ? "" : "s"} reached the 10% threshold
          and need a Company Administrator&apos;s second approval after the
          Client Project Manager&apos;s.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <ApprovalList contractId={contractId} rows={rows} />
        <Link
          href={variationApprovalsHref(contractId)}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          All variations needing second approval
        </Link>
      </CardContent>
    </Card>
  );
}

function ApprovalList({
  contractId,
  rows,
}: {
  contractId: string;
  rows: ContractVariation[];
}) {
  return (
    <ul className="space-y-2">
      {rows.map((variation) => (
        <li
          key={variation.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
        >
          <span className="min-w-0">
            <Link
              href={variationApprovalsHref(contractId, variation.id)}
              className="font-medium break-words text-primary underline-offset-4 hover:underline"
            >
              {variation.referenceNumber} · {variation.title}
            </Link>
            <span className="block text-xs text-muted-foreground">
              {formatAmountChange(
                variation.amountDeltaMinor,
                variation.currencyCode,
              )}{" "}
              · {formatDays(variation.timeAdjustmentDays)}
            </span>
          </span>
          <VariationStatus variation={variation} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The second-approval page: the variations that need it, or one of them
 * with its record and the approve and reject actions. The Company
 * Administrator sees these variations only, not the Project workspace.
 */
export function VariationApprovals({
  companyId,
  contractId,
  variationId,
}: {
  companyId: string;
  contractId: string;
  variationId?: string;
}) {
  const contract = useGetContractByIdQuery({ companyId, contractId });
  const title = contract.currentData?.contract;
  return (
    <div className="space-y-4">
      <div>
        <Link
          href={
            variationId
              ? variationApprovalsHref(contractId)
              : `/dashboards/contracts/${contractId}`
          }
          className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
        >
          <RiArrowLeftLine aria-hidden="true" className="size-4" />
          {variationId
            ? "All variations needing second approval"
            : "Back to contract"}
        </Link>
        <p className="mt-4 text-sm text-muted-foreground">
          {title ? `${title.referenceNumber} · ${title.title}` : "Contract"}
        </p>
        <h1 className="mt-1 type-page-title">Second approval of variations</h1>
      </div>
      {variationId ? (
        <ApprovalDetail
          companyId={companyId}
          contractId={contractId}
          variationId={variationId}
        />
      ) : (
        <ApprovalQueue companyId={companyId} contractId={contractId} />
      )}
    </div>
  );
}

function ApprovalQueue({
  companyId,
  contractId,
}: {
  companyId: string;
  contractId: string;
}) {
  const [all, setAll] = useState(false);
  const list = useGetVariationApprovalsQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
    ...(all
      ? {}
      : { status: EContractVariationStatus.PENDING_SECOND_APPROVAL }),
  });
  const rows = list.currentData?.data ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>
            {all
              ? "Every variation that needed a second approval"
              : "Waiting for your approval"}
          </h2>
        </CardTitle>
        <CardDescription>
          Variations reaching 10% of the original contract value, counting
          approved and pending ones together.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {list.isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : list.error ? (
          <p role="alert" className="text-sm text-destructive">
            {getApiErrorMessage(
              list.error,
              "The variations couldn't be loaded.",
            )}
          </p>
        ) : rows.length ? (
          <ApprovalList contractId={contractId} rows={rows} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {all
              ? "No variation on this contract has needed a second approval."
              : "Nothing is waiting for your approval."}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setAll(!all)}
        >
          {all ? "Show only those waiting" : "Show decided ones too"}
        </Button>
      </CardContent>
    </Card>
  );
}

function ApprovalDetail({
  companyId,
  contractId,
  variationId,
}: {
  companyId: string;
  contractId: string;
  variationId: string;
}) {
  const scope = { companyId, contractId, variationId };
  const query = useGetVariationApprovalQuery(scope);
  const history = useGetVariationApprovalHistoryQuery(scope);
  const [download, downloadState] =
    useCreateVariationApprovalDownloadUrlMutation();
  const [decide, decideState] = useDecideVariationApprovalMutation();
  const [deciding, setDeciding] = useState<EVariationDecision | null>(null);
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const variation = query.currentData;

  if (query.isLoading) return <Skeleton className="h-40 w-full" />;
  if (query.error || !variation) {
    const status = getApiErrorStatus(query.error);
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {status === 404
                ? "Variation was not found"
                : "The variation could not be loaded"}
            </h2>
          </CardTitle>
          <CardDescription>
            {status === 404
              ? "It may not need a second approval, or it belongs to another contract."
              : getApiErrorMessage(query.error, "Try again in a moment.")}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const waiting =
    variation.status === EContractVariationStatus.PENDING_SECOND_APPROVAL;

  async function confirm() {
    if (!reason.trim()) {
      setMissing(true);
      return;
    }
    const result = await decide({
      ...scope,
      body: { decision: deciding!, reason: reason.trim() },
    });
    if (!("error" in result)) {
      notifySuccess(
        deciding === EVariationDecision.APPROVED
          ? "Variation approved"
          : "Variation rejected",
        variation!.referenceNumber,
      );
      setDeciding(null);
      setReason("");
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {variation.referenceNumber}
              </p>
              <CardTitle>
                <h2 className="type-section-title break-words">
                  {variation.title}
                </h2>
              </CardTitle>
              <VariationStatus variation={variation} />
            </div>
            {waiting ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDeciding(EVariationDecision.REJECTED)}
                >
                  Reject
                </Button>
                <Button
                  type="button"
                  onClick={() => setDeciding(EVariationDecision.APPROVED)}
                >
                  Approve
                </Button>
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="text-sm">
          {variation.threshold ? (
            <p>
              Cumulative exposure{" "}
              {formatMoneyMinor(
                variation.threshold.cumulativeExposureMinor,
                variation.currencyCode,
              )}{" "}
              against a threshold of{" "}
              {formatMoneyMinor(
                variation.threshold.thresholdMinor,
                variation.currencyCode,
              )}{" "}
              (10% of the original value,{" "}
              {formatMoneyMinor(
                variation.threshold.originalValueMinor,
                variation.currencyCode,
              )}
              ).
            </p>
          ) : null}
        </CardContent>
      </Card>

      <VariationRecord
        variation={variation}
        downloading={downloadState.isLoading}
        onDownload={(evidence) => {
          void download({ ...scope, evidenceId: evidence.id })
            .unwrap()
            .then(({ url }) => window.location.assign(url))
            .catch((error: unknown) =>
              notifyError(
                error,
                "The file couldn't be downloaded.",
                "Download failed",
              ),
            );
        }}
      />

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>History</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <VariationTimeline
            history={history.currentData ?? []}
            currencyCode={variation.currencyCode}
          />
        </CardContent>
      </Card>

      {deciding ? (
        <ConfirmDialog
          open
          title={`${variation.referenceNumber}: ${deciding === EVariationDecision.APPROVED ? "approve" : "reject"} as second approver?`}
          description={
            deciding === EVariationDecision.APPROVED
              ? "This is the final approval: the contract's current value and revised end date change at once."
              : "A rejection is final. Nothing changes on the contract."
          }
          confirmLabel={
            deciding === EVariationDecision.APPROVED ? "Approve" : "Reject"
          }
          pendingLabel="Saving…"
          isPending={decideState.isLoading}
          destructive={deciding === EVariationDecision.REJECTED}
          error={
            decideState.error
              ? getApiErrorMessage(
                  decideState.error,
                  "The decision couldn't be saved.",
                )
              : null
          }
          onConfirm={() => void confirm()}
          onCancel={() => setDeciding(null)}
        >
          <FormField
            id={`second-decision-${variation.id}-reason`}
            label="Reason"
            required
            error={missing ? "Give a reason for your decision." : undefined}
          >
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setMissing(false);
                }}
              />
            )}
          </FormField>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
