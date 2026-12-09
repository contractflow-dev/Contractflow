"use client";

import Link from "next/link";
import { useState } from "react";
import { RiArrowLeftLine } from "@remixicon/react";
import {
  EContractVariationStatus,
  EVariationDecision,
} from "@contractflow/contracts-schema";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert";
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
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import { formatDateTime } from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useCreateDocumentDownloadUrlMutation } from "@/services/documentsApi";
import { useGetMilestonesQuery } from "@/services/deliveryApi";
import {
  useActOnContractVariationMutation,
  useGetContractVariationHistoryQuery,
  useGetContractVariationQuery,
  type ContractVariationDetail,
} from "@/services/variationsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { useStageNames } from "./project-milestones";
import { ProjectStatusNotice, type ProjectContext } from "./project-ui";
import { VariationSheet } from "./variation-form";
import {
  VariationRecord,
  VariationStatus,
  VariationTimeline,
  formatAmountChange,
} from "./variation-record";
import { formatDays, nextStep, variationActions } from "./variation-rules";

type Step =
  | { kind: "submit" }
  | { kind: "request-information" }
  | { kind: "resubmit" }
  | { kind: "withdraw" }
  | { kind: "decision"; decision: EVariationDecision };

/**
 * One variation in the Project workspace: its record, history, and the
 * actions the viewer's role allows. The API decides every action again.
 */
export function VariationDetail({
  project,
  variationId,
}: {
  project: ProjectContext;
  variationId: string;
}) {
  const { companyId, contractId, contract, permissions } = project;
  const scope = { companyId, contractId, variationId };
  const query = useGetContractVariationQuery(scope);
  const history = useGetContractVariationHistoryQuery(scope);
  const { name: stageName } = useStageNames(project);
  const milestones = useGetMilestonesQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
  });
  const [download, downloadState] = useCreateDocumentDownloadUrlMutation();
  const [act, actState] = useActOnContractVariationMutation();
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const timeZone = useUserTimeZone();
  const back = contractWorkspaceHref(contractId, "project", "variations");
  const variation = query.currentData;

  if (query.isLoading) {
    return (
      <div role="status" aria-label="Loading variation" className="space-y-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (query.error || !variation) {
    const missing = getApiErrorStatus(query.error) === 404;
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {missing
                ? "Variation was not found"
                : "The variation could not be loaded"}
            </h2>
          </CardTitle>
          <CardDescription>
            {missing
              ? "It may belong to another contract, or it is another company's draft."
              : getApiErrorMessage(query.error, "Try again in a moment.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={back}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Back to variations
          </Link>
        </CardContent>
      </Card>
    );
  }

  const can = variationActions(variation, permissions, contract.status);
  const milestoneName = (id: string) =>
    milestones.currentData?.data.find((milestone) => milestone.id === id)
      ?.title ?? null;

  async function startReview() {
    const result = await act({ ...scope, step: "review" });
    if (!("error" in result))
      notifySuccess("Review started", variation!.referenceNumber);
  }

  async function downloadEvidence(evidence: {
    documentId: string;
    documentVersionId: string;
  }) {
    try {
      const { url } = await download({
        companyId,
        contractId,
        documentId: evidence.documentId,
        versionId: evidence.documentVersionId,
      }).unwrap();
      window.location.assign(url);
    } catch (error) {
      notifyError(error, "The file couldn't be downloaded.", "Download failed");
    }
  }

  return (
    <div className="space-y-4">
      <Link
        href={back}
        className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
      >
        <RiArrowLeftLine aria-hidden="true" className="size-4" />
        All variations
      </Link>
      <ProjectStatusNotice notice={permissions.statusNotice} />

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
              <div className="flex flex-wrap items-center gap-2">
                <VariationStatus variation={variation} />
                <span className="text-xs text-muted-foreground">
                  Next: {nextStep(variation)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {can.edit ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditing(true)}
                >
                  {variation.status === EContractVariationStatus.DRAFT
                    ? "Edit draft"
                    : "Change details"}
                </Button>
              ) : null}
              {can.submit ? (
                <Button
                  type="button"
                  onClick={() => setStep({ kind: "submit" })}
                >
                  Submit to the client
                </Button>
              ) : null}
              {can.resubmit ? (
                <Button
                  type="button"
                  onClick={() => setStep({ kind: "resubmit" })}
                >
                  Answer and resubmit
                </Button>
              ) : null}
              {can.startReview ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={actState.isLoading}
                  onClick={() => void startReview()}
                >
                  Start review
                </Button>
              ) : null}
              {can.requestInformation ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep({ kind: "request-information" })}
                >
                  Ask for more information
                </Button>
              ) : null}
              {can.decide ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      setStep({
                        kind: "decision",
                        decision: EVariationDecision.REJECTED,
                      })
                    }
                  >
                    Reject
                  </Button>
                  <Button
                    type="button"
                    onClick={() =>
                      setStep({
                        kind: "decision",
                        decision: EVariationDecision.APPROVED,
                      })
                    }
                  >
                    Approve
                  </Button>
                </>
              ) : null}
              {can.withdraw ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep({ kind: "withdraw" })}
                >
                  Withdraw
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            {formatAmountChange(
              variation.amountDeltaMinor,
              variation.currencyCode,
            )}{" "}
            · {formatDays(variation.timeAdjustmentDays)}
            {variation.submittedAt
              ? ` · submitted ${formatDateTime(variation.submittedAt, { timeZone })}`
              : " · not submitted yet"}
          </p>
          {actState.error ? (
            <Alert variant="destructive">
              <AlertDescription>
                {getApiErrorMessage(actState.error, "That couldn't be done.")}
              </AlertDescription>
            </Alert>
          ) : null}
          {variation.status ===
          EContractVariationStatus.MORE_INFORMATION_REQUIRED ? (
            <InformationRequest history={history.currentData ?? []} />
          ) : null}
          {variation.decisionReason &&
          [
            EContractVariationStatus.REJECTED,
            EContractVariationStatus.WITHDRAWN,
          ].includes(variation.status) ? (
            <Alert
              variant={
                variation.status === EContractVariationStatus.REJECTED
                  ? "destructive"
                  : "default"
              }
            >
              <AlertTitle>
                {variation.status === EContractVariationStatus.REJECTED
                  ? "Rejected"
                  : "Withdrawn"}
              </AlertTitle>
              <AlertDescription className="whitespace-pre-line">
                {variation.decisionReason}
              </AlertDescription>
            </Alert>
          ) : null}
          {variation.status ===
          EContractVariationStatus.PENDING_SECOND_APPROVAL ? (
            <Alert>
              <AlertDescription>
                The Client Project Manager has approved it. It reaches the 10%
                threshold, so a Company Administrator of the client company must
                also approve before anything changes on the contract.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <VariationRecord
        variation={variation}
        stageName={stageName}
        milestoneName={milestoneName}
        downloading={downloadState.isLoading}
        onDownload={(evidence) => void downloadEvidence(evidence)}
      />

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>History</h2>
          </CardTitle>
          <CardDescription>
            Every step, who took it and why. It can&apos;t be changed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <VariationTimeline
            history={history.currentData ?? []}
            currencyCode={variation.currencyCode}
          />
        </CardContent>
      </Card>

      <VariationSheet
        project={project}
        open={editing}
        variation={variation}
        onClose={() => setEditing(false)}
      />
      {step ? (
        <VariationStepDialog
          key={`${step.kind}-${"decision" in step ? step.decision : ""}`}
          variation={variation}
          step={step}
          onConfirm={async (text) => {
            const body =
              step.kind === "submit"
                ? undefined
                : step.kind === "resubmit"
                  ? { response: text }
                  : step.kind === "decision"
                    ? { decision: step.decision, reason: text }
                    : { reason: text };
            const result = await act({ ...scope, step: step.kind, body });
            if ("error" in result)
              return getApiErrorMessage(result.error, "That couldn't be done.");
            notifySuccess(
              STEP_TEXT[step.kind === "decision" ? step.decision : step.kind]
                .done,
              variation.referenceNumber,
            );
            setStep(null);
            return null;
          }}
          onCancel={() => setStep(null)}
        />
      ) : null}
    </div>
  );
}

const STEP_TEXT: Record<
  | "submit"
  | "request-information"
  | "resubmit"
  | "withdraw"
  | EVariationDecision,
  {
    title: string;
    label: string;
    reason: string | null;
    done: string;
    description: string;
  }
> = {
  submit: {
    title: "Submit to the client?",
    label: "Submit",
    reason: null,
    done: "Variation submitted",
    description:
      "The client can then see it. Its details are fixed while they review it.",
  },
  "request-information": {
    title: "Ask for more information?",
    label: "Ask",
    reason: "What do you need?",
    done: "Information requested",
    description:
      "The contractor can change the variation and answer before resubmitting it.",
  },
  resubmit: {
    title: "Answer and resubmit?",
    label: "Resubmit",
    reason: "Your answer",
    done: "Variation resubmitted",
    description: "The client reviews it again with your answer.",
  },
  withdraw: {
    title: "Withdraw this variation?",
    label: "Withdraw",
    reason: "Why are you withdrawing it?",
    done: "Variation withdrawn",
    description:
      "It stays on record, but can't be submitted or approved again.",
  },
  [EVariationDecision.APPROVED]: {
    title: "Approve this variation?",
    label: "Approve",
    reason: "Reason for approval",
    done: "Variation approved",
    description:
      "Below the 10% threshold this is final and the contract value and end date change. At or above it, a Company Administrator must also approve.",
  },
  [EVariationDecision.REJECTED]: {
    title: "Reject this variation?",
    label: "Reject",
    reason: "Reason for rejection",
    done: "Variation rejected",
    description:
      "A rejection is final. The contractor can raise a new variation.",
  },
};

/** A confirmation, with a required reason for every step but submitting. */
export function VariationStepDialog({
  variation,
  step,
  onConfirm,
  onCancel,
}: {
  variation: ContractVariationDetail;
  step: Step;
  /** Resolves to an error to show, or null when done. */
  onConfirm: (text: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const text = STEP_TEXT[step.kind === "decision" ? step.decision : step.kind];
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (text.reason && !reason.trim()) {
      setMissing(true);
      return;
    }
    setPending(true);
    setError(await onConfirm(reason.trim()));
    setPending(false);
  }

  return (
    <ConfirmDialog
      open
      title={`${variation.referenceNumber}: ${text.title}`}
      description={text.description}
      confirmLabel={text.label}
      pendingLabel="Saving…"
      isPending={pending}
      destructive={
        step.kind === "withdraw" ||
        ("decision" in step && step.decision === EVariationDecision.REJECTED)
      }
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onCancel}
    >
      {text.reason ? (
        <FormField
          id={`variation-${variation.id}-${step.kind}-reason`}
          label={text.reason}
          required
          error={missing ? "This is required." : undefined}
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
      ) : null}
    </ConfirmDialog>
  );
}

function InformationRequest({
  history,
}: {
  history: { action: string; reason: string | null }[];
}) {
  const request = [...history]
    .reverse()
    .find(({ action }) => action === "information_requested");
  return (
    <Alert>
      <AlertTitle>The client asked for more information</AlertTitle>
      <AlertDescription className="whitespace-pre-line">
        {request?.reason ?? "See the history below."}
      </AlertDescription>
    </Alert>
  );
}
