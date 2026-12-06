"use client";

import Link from "next/link";
import { useState } from "react";
import { RiAddLine, RiArrowLeftLine } from "@remixicon/react";
import {
  EHseActionStatus,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
} from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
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
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import { formatCalendarDate, formatDateTime } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import type { HseCorrectiveAction } from "@/services/incidentsApi";
import {
  useActOnInspectionActionMutation,
  useActOnInspectionMutation,
  useGetInspectionQuery,
  useRemoveFindingMutation,
  type HseInspectionDetail,
  type HseInspectionFinding,
} from "@/services/inspectionsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { Detail, ProjectStatusNotice, Prose } from "../project/project-ui";
import { InspectionStatus } from "./hse-inspections";
import {
  ACTION_STATUS,
  PRIORITY,
  type IncidentContext,
} from "./incident-rules";
import {
  CompleteInspectionSheet,
  FindingSheet,
  RaiseFindingActionSheet,
  ScheduleInspectionSheet,
} from "./inspection-forms";
import {
  FINDING_RESULT,
  INSPECTION_TYPE,
  RISK_LEVEL,
  externalInspectorName,
  formatScore,
  inspectionActionButtons,
  inspectionButtons,
  inspectionSide,
} from "./inspection-rules";

type Step =
  | { kind: "start" | "cancel" }
  | { kind: "remove"; finding: HseInspectionFinding }
  | {
      kind: "complete-action" | "cancel-action" | "verify" | "return-action";
      action: HseCorrectiveAction;
    };

const STEP_TEXT: Record<
  Step["kind"],
  {
    title: string;
    label: string;
    done: string;
    text: { label: string; required: boolean } | null;
    destructive?: boolean;
    description: string;
  }
> = {
  start: {
    title: "Start the inspection?",
    label: "Start",
    done: "Inspection started",
    text: null,
    description: "You then record the findings item by item.",
  },
  cancel: {
    title: "Cancel this inspection?",
    label: "Cancel inspection",
    done: "Inspection cancelled",
    text: { label: "Why is it cancelled?", required: true },
    destructive: true,
    description: "It stays on the record as cancelled and can't change.",
  },
  remove: {
    title: "Remove this finding?",
    label: "Remove",
    done: "Finding removed",
    text: null,
    destructive: true,
    description: "It is removed from the inspection.",
  },
  "complete-action": {
    title: "Mark this action done?",
    label: "Mark done",
    done: "Action completed",
    text: { label: "What was done", required: true },
    description: "The client's HSE Manager then verifies it.",
  },
  "cancel-action": {
    title: "Cancel this action?",
    label: "Cancel action",
    done: "Action cancelled",
    text: { label: "Why is it no longer needed?", required: true },
    destructive: true,
    description: "It stays on the record as cancelled.",
  },
  verify: {
    title: "Verify this action?",
    label: "Verify",
    done: "Action verified",
    text: null,
    description: "You confirm the work was done. It can't change afterwards.",
  },
  "return-action": {
    title: "Send this action back?",
    label: "Send back",
    done: "Action sent back",
    text: { label: "What still needs doing?", required: true },
    destructive: true,
    description: "It is open again for the contractor.",
  },
};

/**
 * One inspection: its record, its findings and their corrective actions,
 * and the steps the viewer's side and role allow. The API decides each
 * step again.
 */
export function InspectionDetail({
  incidents: context,
  inspectionId,
}: {
  incidents: IncidentContext;
  inspectionId: string;
}) {
  const { companyId, contractId, contract, permissions } = context;
  const scope = { companyId, contractId, inspectionId };
  const query = useGetInspectionQuery(scope);
  const [actOnInspection] = useActOnInspectionMutation();
  const [actOnAction] = useActOnInspectionActionMutation();
  const [removeFinding] = useRemoveFindingMutation();
  const [step, setStep] = useState<Step | null>(null);
  const [sheet, setSheet] = useState<
    | { kind: "edit" | "complete" | "finding" }
    | { kind: "finding" | "action"; finding: HseInspectionFinding }
    | null
  >(null);
  const back = contractWorkspaceHref(contractId, "hse", "inspections");
  const inspection = query.currentData;

  if (query.isLoading) {
    return (
      <div role="status" aria-label="Loading inspection" className="space-y-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (query.error || !inspection) {
    const missing = getApiErrorStatus(query.error) === 404;
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {missing
                ? "Inspection was not found"
                : "The inspection could not be loaded"}
            </h2>
          </CardTitle>
          <CardDescription>
            {missing
              ? "It may belong to another contract, or the other side hasn't completed it yet."
              : getApiErrorMessage(query.error, "Try again in a moment.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={back}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Back to inspections
          </Link>
        </CardContent>
      </Card>
    );
  }

  const can = inspectionButtons(inspection, permissions);
  const unanswered = inspection.findings.filter(
    (finding) =>
      finding.result === EHseInspectionResult.NON_COMPLIANT &&
      finding.riskLevel === EHseInspectionRiskLevel.HIGH &&
      !finding.actions.some(
        ({ status }) => status !== EHseActionStatus.CANCELLED,
      ),
  );

  async function run(current: Step, text: string): Promise<string | null> {
    const result =
      "action" in current
        ? await actOnAction({
            ...scope,
            actionId: current.action.id,
            step:
              current.kind === "complete-action"
                ? "complete"
                : current.kind === "cancel-action"
                  ? "cancel"
                  : current.kind === "return-action"
                    ? "return"
                    : "verify",
            text,
          })
        : "finding" in current
          ? await removeFinding({ ...scope, findingId: current.finding.id })
          : await actOnInspection({ ...scope, step: current.kind, text });
    if ("error" in result)
      return getApiErrorMessage(result.error, "That couldn't be done.");
    notifySuccess(STEP_TEXT[current.kind].done, inspection!.referenceNumber);
    setStep(null);
    return null;
  }

  return (
    <div className="space-y-6">
      <Link
        href={back}
        className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
      >
        <RiArrowLeftLine aria-hidden="true" className="size-4" />
        All inspections
      </Link>
      <ProjectStatusNotice notice={permissions.statusNotice} />

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {inspection.siteName} · run by the{" "}
                {inspectionSide(inspection, contract).toLowerCase()}
              </p>
              <CardTitle>
                <h2 className="type-section-title">
                  {inspection.referenceNumber} ·{" "}
                  {INSPECTION_TYPE[inspection.inspectionType]}
                </h2>
              </CardTitle>
              <InspectionStatus inspection={inspection} />
            </div>
            <div className="flex flex-wrap gap-2">
              {can.edit ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSheet({ kind: "edit" })}
                >
                  Edit
                </Button>
              ) : null}
              {can.cancel ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep({ kind: "cancel" })}
                >
                  Cancel inspection
                </Button>
              ) : null}
              {can.start ? (
                <Button
                  type="button"
                  onClick={() => setStep({ kind: "start" })}
                >
                  Start inspection
                </Button>
              ) : null}
              {can.complete ? (
                <Button
                  type="button"
                  onClick={() => setSheet({ kind: "complete" })}
                >
                  Complete inspection
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {can.complete && unanswered.length ? (
            <Alert>
              <AlertDescription>
                Raise a corrective action on each high-risk non-compliant
                finding before completing: item{" "}
                {unanswered.map(({ itemNumber }) => itemNumber).join(", ")}.
              </AlertDescription>
            </Alert>
          ) : null}
          <InspectionRecord inspection={inspection} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>
                <h2>Findings</h2>
              </CardTitle>
              <CardDescription>
                {inspection.findingCount
                  ? `${inspection.nonCompliantCount} of ${inspection.findingCount} non-compliant.`
                  : "Each checked item, with what was found."}
              </CardDescription>
            </div>
            {can.record ? (
              <Button
                type="button"
                onClick={() => setSheet({ kind: "finding" })}
              >
                <RiAddLine aria-hidden="true" data-icon="inline-start" />
                Record a finding
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {inspection.findings.length ? (
            <ol className="divide-y rounded-2xl border">
              {inspection.findings.map((finding) => (
                <FindingRow
                  key={finding.id}
                  finding={finding}
                  inspection={inspection}
                  context={context}
                  onEdit={() => setSheet({ kind: "finding", finding })}
                  onRemove={() => setStep({ kind: "remove", finding })}
                  onRaise={() => setSheet({ kind: "action", finding })}
                  onStep={(kind, action) => setStep({ kind, action })}
                />
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">
              {can.start
                ? "Start the inspection to record findings."
                : "No findings recorded."}
            </p>
          )}
        </CardContent>
      </Card>

      <ScheduleInspectionSheet
        context={context}
        inspection={inspection}
        open={sheet?.kind === "edit"}
        onClose={() => setSheet(null)}
      />
      <FindingSheet
        context={context}
        inspection={inspection}
        finding={
          sheet?.kind === "finding" && "finding" in sheet
            ? sheet.finding
            : undefined
        }
        open={sheet?.kind === "finding"}
        onClose={() => setSheet(null)}
      />
      <RaiseFindingActionSheet
        context={context}
        inspection={inspection}
        finding={sheet?.kind === "action" ? sheet.finding : null}
        open={sheet?.kind === "action"}
        onClose={() => setSheet(null)}
      />
      <CompleteInspectionSheet
        context={context}
        inspection={inspection}
        open={sheet?.kind === "complete"}
        onClose={() => setSheet(null)}
      />
      {step ? (
        <StepDialog
          key={
            step.kind +
            ("action" in step
              ? step.action.id
              : "finding" in step
                ? step.finding.id
                : "")
          }
          title={`${inspection.referenceNumber}: ${STEP_TEXT[step.kind].title}`}
          step={step}
          onConfirm={(text) => run(step, text)}
          onCancel={() => setStep(null)}
        />
      ) : null}
    </div>
  );
}

function InspectionRecord({ inspection }: { inspection: HseInspectionDetail }) {
  const timeZone = useUserTimeZone();
  const external = externalInspectorName(inspection);
  const score = formatScore(inspection.scoreBps);
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      <Detail label="Scheduled for">
        {formatCalendarDate(inspection.scheduledDate)}
      </Detail>
      <Detail label="Inspector">
        {inspection.inspectorName ?? "Member"}
        {external ? ` · carried out by ${external}` : ""}
      </Detail>
      {inspection.startedAt ? (
        <Detail label="Started">
          {formatDateTime(inspection.startedAt, { timeZone })}
        </Detail>
      ) : null}
      {inspection.conductedAt ? (
        <Detail label="Took place">
          {formatDateTime(inspection.conductedAt, { timeZone })}
        </Detail>
      ) : null}
      {score ? <Detail label="Score">{score}</Detail> : null}
      {inspection.summary ? (
        <Detail label="Summary" className="sm:col-span-2">
          <Prose text={inspection.summary} />
        </Detail>
      ) : null}
      {inspection.cancellationReason ? (
        <Detail label="Cancelled" className="sm:col-span-2">
          <Prose text={inspection.cancellationReason} />
        </Detail>
      ) : null}
    </dl>
  );
}

function FindingRow({
  finding,
  inspection,
  context,
  onEdit,
  onRemove,
  onRaise,
  onStep,
}: {
  finding: HseInspectionFinding;
  inspection: HseInspectionDetail;
  context: IncidentContext;
  onEdit: () => void;
  onRemove: () => void;
  onRaise: () => void;
  onStep: (
    kind: "complete-action" | "cancel-action" | "verify" | "return-action",
    action: HseCorrectiveAction,
  ) => void;
}) {
  const can = inspectionButtons(inspection, context.permissions);
  const { label, tone } = FINDING_RESULT[finding.result];
  const nonCompliant = finding.result === EHseInspectionResult.NON_COMPLIANT;
  return (
    <li className="space-y-3 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">
            {finding.itemNumber}. {finding.category}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant={TONE_VARIANT[tone]}>{label}</Badge>
            <span className="text-muted-foreground">
              {RISK_LEVEL[finding.riskLevel]}
            </span>
          </p>
          <p className="break-words whitespace-pre-line">
            {finding.description}
          </p>
          {finding.recommendation ? (
            <p className="text-xs text-muted-foreground">
              Recommendation: {finding.recommendation}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {can.record ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onEdit}
              >
                Edit
              </Button>
              {finding.actions.length ? null : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onRemove}
                >
                  Remove
                </Button>
              )}
            </>
          ) : null}
          {can.raise && nonCompliant ? (
            <Button type="button" size="sm" onClick={onRaise}>
              Raise action
            </Button>
          ) : null}
        </div>
      </div>
      {finding.actions.length ? (
        <ul
          aria-label={`Corrective actions for item ${finding.itemNumber}`}
          className="space-y-2 border-l-2 pl-3"
        >
          {finding.actions.map((action) => (
            <ActionRow
              key={action.id}
              action={action}
              inspection={inspection}
              context={context}
              onStep={(kind) => onStep(kind, action)}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function ActionRow({
  action,
  inspection,
  context,
  onStep,
}: {
  action: HseCorrectiveAction;
  inspection: HseInspectionDetail;
  context: IncidentContext;
  onStep: (
    kind: "complete-action" | "cancel-action" | "verify" | "return-action",
  ) => void;
}) {
  const can = inspectionActionButtons(action, inspection, context.permissions);
  const { label, tone } = ACTION_STATUS[action.status];
  return (
    <li className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <p className="break-words">{action.description}</p>
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant={TONE_VARIANT[tone]}>{label}</Badge>
          {action.isOverdue ? (
            <Badge variant="destructive">Overdue</Badge>
          ) : null}
          <span>
            {PRIORITY[action.priority]} priority · due{" "}
            {formatCalendarDate(action.dueDate)} ·{" "}
            {action.assigneeName ?? "Assigned member"}
          </span>
        </p>
        {action.completionNote ? (
          <p className="text-xs">Done: {action.completionNote}</p>
        ) : null}
        {action.returnReason && action.status === EHseActionStatus.OPEN ? (
          <p className="text-xs text-destructive">
            Sent back: {action.returnReason}
          </p>
        ) : null}
        {action.cancellationReason ? (
          <p className="text-xs">Cancelled: {action.cancellationReason}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {can.cancel ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onStep("cancel-action")}
          >
            Cancel action
          </Button>
        ) : null}
        {can.complete ? (
          <Button
            type="button"
            size="sm"
            onClick={() => onStep("complete-action")}
          >
            Mark done
          </Button>
        ) : null}
        {can.verify ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onStep("return-action")}
            >
              Send back
            </Button>
            <Button type="button" size="sm" onClick={() => onStep("verify")}>
              Verify
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

function StepDialog({
  title,
  step,
  onConfirm,
  onCancel,
}: {
  title: string;
  step: Step;
  onConfirm: (text: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const text = STEP_TEXT[step.kind];
  const [value, setValue] = useState("");
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (text.text?.required && !value.trim()) {
      setMissing(true);
      return;
    }
    setPending(true);
    setError(await onConfirm(value.trim()));
    setPending(false);
  }

  return (
    <ConfirmDialog
      open
      title={title}
      description={text.description}
      confirmLabel={text.label}
      pendingLabel="Saving…"
      isPending={pending}
      destructive={text.destructive}
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onCancel}
    >
      {text.text ? (
        <FormField
          id={`inspection-step-${step.kind}`}
          label={text.text.label}
          required={text.text.required}
          error={missing ? "This is required." : undefined}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              maxLength={2000}
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                setMissing(false);
              }}
            />
          )}
        </FormField>
      ) : null}
    </ConfirmDialog>
  );
}
