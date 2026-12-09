"use client";

import { RiAlertLine, RiFileTextLine } from "@remixicon/react";
import {
  EVariationApprovalStep,
  EVariationDecision,
} from "@contractflow/contracts-schema";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import {
  formatCalendarDate,
  formatDateTime,
  formatMoneyMinor,
} from "@/lib/format";
import type {
  ContractVariation,
  ContractVariationDetail,
  ContractVariationEvidence,
  ContractVariationHistoryEntry,
} from "@/services/variationsApi";
import { Detail, Prose } from "./project-ui";
import {
  VARIATION_CATEGORY,
  VARIATION_HISTORY_LABEL,
  VARIATION_STATUS,
  formatDays,
} from "./variation-rules";
import { addCalendarDays } from "./variation-dates";

export function VariationStatus({
  variation,
}: {
  variation: Pick<ContractVariation, "status">;
}) {
  const { label, tone } = VARIATION_STATUS[variation.status];
  return (
    <Badge variant={TONE_VARIANT[tone]} data-status={variation.status}>
      {label}
    </Badge>
  );
}

/** A signed amount: "+₦30,000,000.00", "−₦10,000,000.00", "No change". */
export function formatAmountChange(
  amountMinor: string,
  currencyCode: string,
): string {
  const value = BigInt(amountMinor);
  if (value === BigInt(0)) return "No change";
  const magnitude = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? "−" : "+"}${formatMoneyMinor(magnitude.toString(), currencyCode)}`;
}

/**
 * A variation's content, proposed effect, stages and milestones, supporting
 * documents, client decisions and threshold. Names of stages and milestones
 * are shown when the reader can see them (Project workspace); otherwise
 * they are counted.
 */
export function VariationRecord({
  variation,
  stageName,
  milestoneName,
  onDownload,
  downloading,
}: {
  variation: ContractVariationDetail;
  stageName?: (id: string) => string | null;
  milestoneName?: (id: string) => string | null;
  onDownload: (evidence: ContractVariationEvidence) => void;
  downloading?: boolean;
}) {
  const currency = variation.currencyCode;
  const proposedValue = (
    BigInt(variation.originalValueMinor) + BigInt(variation.amountDeltaMinor)
  ).toString();
  const proposedEnd =
    variation.timeAdjustmentDays === 0
      ? null
      : addCalendarDays(
          variation.originalEndDate,
          variation.timeAdjustmentDays,
        );
  return (
    <div className="space-y-4">
      {variation.overlaps.length ? (
        <Alert>
          <RiAlertLine aria-hidden="true" />
          <AlertTitle>
            Other open variations name the same stages or milestones
          </AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-5">
              {variation.overlaps.map((overlap) => (
                <li key={overlap.variationId}>
                  {overlap.referenceNumber} · {overlap.title} (
                  {VARIATION_STATUS[overlap.status].label})
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>The change</h2>
          </CardTitle>
          <CardDescription>
            {VARIATION_CATEGORY[variation.category].label}:{" "}
            {VARIATION_CATEGORY[variation.category].description}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Description" className="sm:col-span-2">
              <Prose text={variation.description} />
            </Detail>
            <Detail label="Justification" className="sm:col-span-2">
              <Prose text={variation.justification} />
            </Detail>
            <Detail label="Scope changes">
              <Prose text={variation.scopeImpact} />
            </Detail>
            <Detail label="Schedule changes">
              <Prose text={variation.scheduleImpact} />
            </Detail>
            {variation.supersedes ? (
              <Detail label="Amends" className="sm:col-span-2">
                {variation.supersedes.referenceNumber} ·{" "}
                {variation.supersedes.title}
              </Detail>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Effect if approved</h2>
          </CardTitle>
          <CardDescription>
            Nothing changes on the contract until the variation is approved.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-3">
            <Detail label="Original value">
              {formatMoneyMinor(variation.originalValueMinor, currency)}
            </Detail>
            <Detail label="Change">
              {formatAmountChange(variation.amountDeltaMinor, currency)}
            </Detail>
            <Detail label="Value with this variation alone">
              {formatMoneyMinor(proposedValue, currency)}
            </Detail>
            <Detail label="Original end date">
              {formatCalendarDate(variation.originalEndDate)}
            </Detail>
            <Detail label="Change">
              {formatDays(variation.timeAdjustmentDays)}
            </Detail>
            <Detail label="End date with this variation alone">
              {proposedEnd ? formatCalendarDate(proposedEnd) : "Unchanged"}
            </Detail>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Stages and milestones</h2>
          </CardTitle>
          <CardDescription>
            Named so the change is explicit. Approval never completes a
            milestone or changes its progress.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Affected stages">
              <NameList
                ids={variation.affectedStageIds}
                name={stageName}
                noun="stage"
              />
            </Detail>
            <Detail label="Affected milestones">
              <NameList
                ids={variation.affectedMilestoneIds}
                name={milestoneName}
                noun="milestone"
              />
            </Detail>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Supporting documents</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {variation.evidence.length ? (
            <ul className="space-y-2">
              {variation.evidence.map((evidence) => (
                <li
                  key={evidence.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <RiFileTextLine
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium break-words">
                        {evidence.title}
                      </span>
                      <span className="block text-xs break-words text-muted-foreground">
                        {evidence.fileName} · version {evidence.versionNumber}
                        {evidence.caption ? ` · ${evidence.caption}` : ""}
                      </span>
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={downloading}
                    onClick={() => onDownload(evidence)}
                    aria-label={`Download ${evidence.title}`}
                  >
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No supporting documents yet.
            </p>
          )}
        </CardContent>
      </Card>

      <VariationDecisions variation={variation} />
    </div>
  );
}

function NameList({
  ids,
  name,
  noun,
}: {
  ids: string[];
  name?: (id: string) => string | null;
  noun: string;
}) {
  if (!ids.length)
    return <span className="text-muted-foreground">None named</span>;
  if (!name)
    return (
      <span>
        {ids.length} {noun}
        {ids.length === 1 ? "" : "s"}
      </span>
    );
  return (
    <ul className="space-y-0.5">
      {ids.map((id) => (
        <li key={id}>{name(id) ?? `A ${noun} you can't see`}</li>
      ))}
    </ul>
  );
}

/** The client decisions, and the threshold that decided whether two are needed. */
export function VariationDecisions({
  variation,
}: {
  variation: ContractVariationDetail;
}) {
  const timeZone = useUserTimeZone();
  const currency = variation.currencyCode;
  const threshold = variation.threshold;
  const steps = [
    EVariationApprovalStep.INITIAL,
    ...(variation.requiresSecondApproval
      ? [EVariationApprovalStep.SECOND]
      : []),
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Approval</h2>
        </CardTitle>
        <CardDescription>
          {variation.requiresSecondApproval === null
            ? "Worked out when the variation is submitted."
            : variation.requiresSecondApproval
              ? "Two approvals: the Client Project Manager first, then a Company Administrator of the client company, a different person. The Client Project Manager’s approval is not the final one."
              : "The Client Project Manager’s approval is final."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-2">
          {steps.map((step) => {
            const decision = variation.approvals.find(
              (approval) => approval.step === step,
            );
            const who =
              step === EVariationApprovalStep.INITIAL
                ? "Client Project Manager"
                : "Company Administrator (second approval)";
            return (
              <li key={step} className="rounded-xl border p-3 text-sm">
                <p className="font-medium">{who}</p>
                {decision ? (
                  <p className="text-muted-foreground">
                    {decision.decision === EVariationDecision.APPROVED
                      ? "Approved"
                      : "Rejected"}{" "}
                    · {formatDateTime(decision.decidedAt, { timeZone })}
                    <span className="block whitespace-pre-line text-foreground">
                      {decision.reason}
                    </span>
                  </p>
                ) : (
                  <p className="text-muted-foreground">Not decided yet</p>
                )}
              </li>
            );
          })}
        </ol>
        {threshold ? (
          <dl className="grid gap-3 rounded-xl bg-muted/50 p-3 sm:grid-cols-2">
            <Detail label="Threshold (10% of the original value)">
              {formatMoneyMinor(threshold.thresholdMinor, currency)}
            </Detail>
            <Detail label="Cumulative exposure">
              {formatMoneyMinor(threshold.cumulativeExposureMinor, currency)}
            </Detail>
            <Detail label="Approved variations">
              {formatMoneyMinor(threshold.approvedExposureMinor, currency)}
            </Detail>
            <Detail label="Other pending variations">
              {formatMoneyMinor(threshold.pendingExposureMinor, currency)}
            </Detail>
            <Detail label="This proposal">
              {formatMoneyMinor(threshold.proposalExposureMinor, currency)}
            </Detail>
            <Detail label="Calculated">
              {formatDateTime(threshold.computedAt, { timeZone })}
            </Detail>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Exposure adds increases and decreases alike, so a change
              can&apos;t be split or offset to avoid the second approval.
            </p>
          </dl>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** The variation's history, oldest first. */
export function VariationTimeline({
  history,
  currencyCode,
}: {
  history: ContractVariationHistoryEntry[];
  currencyCode: string;
}) {
  const timeZone = useUserTimeZone();
  if (!history.length)
    return <p className="text-sm text-muted-foreground">No history yet.</p>;
  return (
    <ol className="space-y-3" aria-label="Variation history">
      {history.map((entry) => (
        <li key={entry.id} className="border-s-2 ps-3 text-sm">
          <p className="font-medium">
            {VARIATION_HISTORY_LABEL[entry.action] ?? entry.action}
          </p>
          <p className="text-xs text-muted-foreground">
            {entry.actorRole} · {formatDateTime(entry.occurredAt, { timeZone })}
          </p>
          {entry.reason ? (
            <p className="whitespace-pre-line">{entry.reason}</p>
          ) : null}
          <ChangeLine entry={entry} currencyCode={currencyCode} />
        </li>
      ))}
    </ol>
  );
}

function ChangeLine({
  entry,
  currencyCode,
}: {
  entry: ContractVariationHistoryEntry;
  currencyCode: string;
}) {
  const before = entry.before ?? {};
  const after = entry.after ?? {};
  if ("currentValueMinor" in after) {
    return (
      <p className="text-xs text-muted-foreground">
        Current value{" "}
        {formatMoneyMinor(String(before.currentValueMinor), currencyCode)} →{" "}
        {formatMoneyMinor(String(after.currentValueMinor), currencyCode)}
      </p>
    );
  }
  if ("revisedEndDate" in after) {
    const show = (value: unknown) =>
      value ? formatCalendarDate(String(value)) : "none";
    return (
      <p className="text-xs text-muted-foreground">
        Revised end date {show(before.revisedEndDate)} →{" "}
        {show(after.revisedEndDate)}
      </p>
    );
  }
  if (entry.action === "updated") {
    const fields = Object.keys(after);
    return fields.length ? (
      <p className="text-xs text-muted-foreground">
        Changed: {fields.join(", ")}
      </p>
    ) : null;
  }
  return null;
}
