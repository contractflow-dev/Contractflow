"use client";

import Link from "next/link";
import { useState } from "react";
import { RiAddLine, RiArrowLeftLine } from "@remixicon/react";
import {
  EHseActionStatus,
  EHseIncidentStatus,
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
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Textarea } from "@workspace/ui/components/textarea";
import { ConfirmDialog } from "@/components/confirm-dialog/confirm-dialog";
import { FormField } from "@/components/forms/form-field";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/apiError";
import {
  formatCalendarDate,
  formatDateTime,
  formatMoneyMinor,
} from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import {
  useActOnCorrectiveActionMutation,
  useActOnIncidentMutation,
  useGetIncidentQuery,
  type HseCorrectiveAction,
  type HseIncidentDetail,
} from "@/services/incidentsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { Detail, ProjectStatusNotice, Prose } from "../project/project-ui";
import { IncidentStatus, SeverityBadge } from "./hse-incidents";
import {
  InvestigationSheet,
  PeopleSheet,
  RaiseActionSheet,
} from "./incident-forms";
import {
  ACTION_STATUS,
  INCIDENT_TYPE,
  INVOLVEMENT,
  PRIORITY,
  correctiveActionButtons,
  incidentActions,
  incidentNextStep,
  incidentSides,
  type IncidentContext,
} from "./incident-rules";

type Step =
  | { kind: "investigate" | "submit" | "close" | "return" }
  | {
      kind: "complete" | "cancel" | "verify" | "return-action";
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
  investigate: {
    title: "Start the investigation?",
    label: "Start",
    done: "Investigation started",
    text: null,
    description:
      "You then record the root cause, the people involved and any corrective actions.",
  },
  submit: {
    title: "Submit for closure?",
    label: "Submit",
    done: "Submitted for closure",
    text: null,
    description:
      "The client's HSE Manager verifies the completed corrective actions and closes the incident, or returns it.",
  },
  close: {
    title: "Close this incident?",
    label: "Close incident",
    done: "Incident closed",
    text: { label: "Closing note", required: false },
    description:
      "A closed incident, its people and its actions can't change afterwards.",
  },
  return: {
    title: "Return to the investigation?",
    label: "Return",
    done: "Returned to the investigation",
    text: { label: "What is missing?", required: true },
    destructive: true,
    description: "The contractor's HSE team sees your reason.",
  },
  complete: {
    title: "Mark this action done?",
    label: "Mark done",
    done: "Action completed",
    text: { label: "What was done", required: true },
    description: "The client's HSE Manager then verifies it.",
  },
  cancel: {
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
    description:
      "It is open again. If the incident was waiting to be closed, it returns to the investigation.",
  },
};

/**
 * One incident: what happened, the investigation, the people involved (HSE
 * roles only), its corrective actions, and the steps the viewer's role
 * allows. The API decides each step again.
 */
export function IncidentDetail({
  incidents: context,
  incidentId,
}: {
  incidents: IncidentContext;
  incidentId: string;
}) {
  const { companyId, contractId, contract, permissions, workspace } = context;
  const scope = { companyId, contractId, incidentId };
  const timeZone = useUserTimeZone();
  const sides = incidentSides(contract);
  const query = useGetIncidentQuery(scope);
  const [actOnIncident] = useActOnIncidentMutation();
  const [actOnAction] = useActOnCorrectiveActionMutation();
  const [step, setStep] = useState<Step | null>(null);
  const [sheet, setSheet] = useState<
    "investigation" | "people" | "action" | null
  >(null);
  const back = contractWorkspaceHref(contractId, workspace, "incidents");
  const incident = query.currentData;

  if (query.isLoading) {
    return (
      <div role="status" aria-label="Loading incident" className="space-y-4">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (query.error || !incident) {
    const missing = getApiErrorStatus(query.error) === 404;
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {missing
                ? "Incident was not found"
                : "The incident could not be loaded"}
            </h2>
          </CardTitle>
          <CardDescription>
            {missing
              ? "It may belong to another contract."
              : getApiErrorMessage(query.error, "Try again in a moment.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={back}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Back to incidents
          </Link>
        </CardContent>
      </Card>
    );
  }

  const can = incidentActions(incident, permissions);

  async function run(current: Step, text: string): Promise<string | null> {
    const result =
      "action" in current
        ? await actOnAction({
            companyId,
            contractId,
            actionId: current.action.id,
            step: current.kind === "return-action" ? "return" : current.kind,
            text,
          })
        : await actOnIncident({ ...scope, step: current.kind, text });
    if ("error" in result)
      return getApiErrorMessage(result.error, "That couldn't be done.");
    notifySuccess(STEP_TEXT[current.kind].done, incident!.referenceNumber);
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
        All incidents
      </Link>
      <ProjectStatusNotice notice={permissions.statusNotice} />

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {incident.siteName} · {incident.locationDetail}
              </p>
              <CardTitle>
                <h2 className="type-section-title">
                  {incident.referenceNumber} ·{" "}
                  {INCIDENT_TYPE[incident.incidentType]}
                </h2>
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <IncidentStatus incident={incident} />
                <SeverityBadge severity={incident.severity} />
                {incident.isNotifiable ? (
                  <Badge variant="outline" className="font-normal">
                    Notifiable
                  </Badge>
                ) : null}
                <span className="text-xs text-muted-foreground">
                  Next: {incidentNextStep(incident, sides)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {can.investigate ? (
                <Button
                  type="button"
                  onClick={() => setStep({ kind: "investigate" })}
                >
                  Start investigation
                </Button>
              ) : null}
              {can.edit ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSheet("investigation")}
                >
                  Edit investigation
                </Button>
              ) : null}
              {can.submit ? (
                <Button
                  type="button"
                  onClick={() => setStep({ kind: "submit" })}
                >
                  Submit for closure
                </Button>
              ) : null}
              {can.decide ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep({ kind: "return" })}
                  >
                    Return
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setStep({ kind: "close" })}
                  >
                    Close incident
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            Happened {formatDateTime(incident.occurredAt, { timeZone })} ·
            reported {formatDateTime(incident.reportedAt, { timeZone })}
          </p>
          {incident.returnReason &&
          incident.status === EHseIncidentStatus.UNDER_INVESTIGATION ? (
            <Alert>
              <AlertTitle>Returned by the {sides.client}</AlertTitle>
              <AlertDescription className="whitespace-pre-line">
                {incident.returnReason}
              </AlertDescription>
            </Alert>
          ) : null}
          {incident.isNotifiable &&
          !incident.authorityNotifiedAt &&
          incident.status !== EHseIncidentStatus.CLOSED ? (
            <Alert variant="destructive">
              <AlertDescription>
                This incident must be reported to an authority. Record when and
                to whom under Edit investigation; it can&apos;t be closed until
                then.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <IncidentRecord incident={incident} />

      {incident.people ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>
                  <h2>People involved</h2>
                </CardTitle>
                <CardDescription>Shown to HSE roles only.</CardDescription>
              </div>
              {can.edit ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSheet("people")}
                >
                  Edit people
                </Button>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {incident.people.length ? (
              <ul className="divide-y rounded-2xl border">
                {incident.people.map((person) => (
                  <li key={person.id} className="space-y-1 px-4 py-3 text-sm">
                    <p className="font-medium">
                      {person.firstName} {person.lastName}{" "}
                      <span className="font-normal text-muted-foreground">
                        · {INVOLVEMENT[person.involvement]}
                        {person.employerName ? ` · ${person.employerName}` : ""}
                        {person.jobTitle ? ` · ${person.jobTitle}` : ""}
                      </span>
                    </p>
                    {person.injuryDescription ? (
                      <p>
                        Injury: {person.injuryDescription}
                        {person.bodyPartAffected
                          ? ` (${person.bodyPartAffected})`
                          : ""}
                      </p>
                    ) : null}
                    {person.treatmentGiven ? (
                      <p>Treatment: {person.treatmentGiven}</p>
                    ) : null}
                    {person.statement ? (
                      <p className="whitespace-pre-line text-muted-foreground">
                        {person.statement}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                No one recorded yet.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <Alert>
          <AlertDescription>
            The people involved are recorded by the HSE teams and shown to HSE
            roles only.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>
                <h2>Corrective actions</h2>
              </CardTitle>
              <CardDescription>
                What must change so it doesn&apos;t happen again.
              </CardDescription>
            </div>
            {can.edit ? (
              <Button type="button" onClick={() => setSheet("action")}>
                <RiAddLine aria-hidden="true" data-icon="inline-start" />
                Raise an action
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {incident.actions.length ? (
            <ul className="divide-y rounded-2xl border">
              {incident.actions.map((action) => (
                <CorrectiveActionRow
                  key={action.id}
                  action={action}
                  incident={incident}
                  context={context}
                  onStep={(kind) => setStep({ kind, action })}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No corrective actions yet.
            </p>
          )}
        </CardContent>
      </Card>

      <InvestigationSheet
        context={context}
        incident={incident}
        open={sheet === "investigation"}
        onClose={() => setSheet(null)}
      />
      <PeopleSheet
        context={context}
        incident={incident}
        open={sheet === "people"}
        onClose={() => setSheet(null)}
      />
      <RaiseActionSheet
        context={context}
        incident={incident}
        open={sheet === "action"}
        onClose={() => setSheet(null)}
      />
      {step ? (
        <StepDialog
          key={step.kind + ("action" in step ? step.action.id : "")}
          title={`${incident.referenceNumber}: ${STEP_TEXT[step.kind].title}`}
          step={step}
          onConfirm={(text) => run(step, text)}
          onCancel={() => setStep(null)}
        />
      ) : null}
    </div>
  );
}

function IncidentRecord({ incident }: { incident: HseIncidentDetail }) {
  const timeZone = useUserTimeZone();
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Record</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label="What happened" className="sm:col-span-2">
            <Prose text={incident.description} />
          </Detail>
          <Detail label="Action taken straight away" className="sm:col-span-2">
            <Prose text={incident.immediateActionTaken} />
          </Detail>
          <Detail label="Root cause" className="sm:col-span-2">
            <Prose text={incident.rootCause} />
          </Detail>
          <Detail label="Investigation summary" className="sm:col-span-2">
            <Prose text={incident.investigationSummary} />
          </Detail>
          <Detail label="Lost time">
            {incident.lostTimeDays} day{incident.lostTimeDays === 1 ? "" : "s"}
          </Detail>
          <Detail label="Estimated cost">
            {incident.estimatedCostMinor
              ? formatMoneyMinor(
                  incident.estimatedCostMinor,
                  incident.currencyCode,
                )
              : "Not given"}
          </Detail>
          {incident.isNotifiable ? (
            <Detail label="Reported to the authority" className="sm:col-span-2">
              {incident.authorityNotifiedAt
                ? `${incident.authorityName}, ${formatDateTime(incident.authorityNotifiedAt, { timeZone })}${incident.authorityReference ? ` (ref. ${incident.authorityReference})` : ""}`
                : "Not yet"}
            </Detail>
          ) : null}
          {incident.closedAt ? (
            <Detail label="Closed" className="sm:col-span-2">
              {formatDateTime(incident.closedAt, { timeZone })}
              {incident.closureNote ? ` · ${incident.closureNote}` : ""}
            </Detail>
          ) : null}
        </dl>
      </CardContent>
    </Card>
  );
}

function CorrectiveActionRow({
  action,
  incident,
  context,
  onStep,
}: {
  action: HseCorrectiveAction;
  incident: HseIncidentDetail;
  context: IncidentContext;
  onStep: (kind: "complete" | "cancel" | "verify" | "return-action") => void;
}) {
  const can = correctiveActionButtons(action, incident, context.permissions);
  const { label, tone } = ACTION_STATUS[action.status];
  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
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
              onClick={() => onStep("cancel")}
            >
              Cancel action
            </Button>
          ) : null}
          {can.complete ? (
            <Button type="button" size="sm" onClick={() => onStep("complete")}>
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
          id={`incident-step-${step.kind}`}
          label={text.text.label}
          required={text.text.required}
          optional={!text.text.required}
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
