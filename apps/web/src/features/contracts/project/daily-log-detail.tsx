"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { RiArrowLeftLine } from "@remixicon/react";
import { ESiteDailyLogStatus } from "@contractflow/contracts-schema";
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
import {
  formatCalendarDate,
  formatDateTime,
  humanizeEnumValue,
} from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/notify";
import {
  useCorrectDailyLogMutation,
  useDiscardDailyLogMutation,
  useGetDailyLogQuery,
  useGetProjectSitesQuery,
  useSubmitDailyLogMutation,
} from "@/services/dailyLogsApi";
import { useCreateDocumentDownloadUrlMutation } from "@/services/documentsApi";
import { DailyLogSheet } from "./daily-log-form";
import { dailyLogHref, dailyLogsHref, formatMinutes } from "./daily-log-rules";
import { DailyLogStatus } from "./project-daily-logs";
import {
  Detail,
  Prose,
  ProjectStatusNotice,
  type ProjectContext,
} from "./project-ui";

type Step = "submit" | "discard" | "correct";

/** One daily log, its lines and versions, and what the viewer may do with it. */
export function DailyLogDetail({
  project,
  logId,
}: {
  project: ProjectContext;
  logId: string;
}) {
  const { companyId, contractId, permissions } = project;
  const router = useRouter();
  const timeZone = useUserTimeZone();
  const scope = { companyId, contractId, logId };
  const query = useGetDailyLogQuery(scope);
  const sites = useGetProjectSitesQuery({ companyId, contractId });
  const [submitLog, submitState] = useSubmitDailyLogMutation();
  const [discardLog, discardState] = useDiscardDailyLogMutation();
  const [correctLog, correctState] = useCorrectDailyLogMutation();
  const [download, downloadState] = useCreateDocumentDownloadUrlMutation();
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const [reason, setReason] = useState("");
  const [missingReason, setMissingReason] = useState(false);
  const log = query.currentData;

  if (query.isLoading) {
    return (
      <Skeleton
        role="status"
        aria-label="Loading daily log"
        className="h-40 w-full"
      />
    );
  }
  if (query.error || !log) {
    const missing = getApiErrorStatus(query.error) === 404;
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              {missing
                ? "Daily log was not found"
                : "The daily log could not be loaded"}
            </h2>
          </CardTitle>
          <CardDescription>
            {missing
              ? "It may be another company's draft, or a draft that was discarded."
              : getApiErrorMessage(query.error, "Try again in a moment.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={dailyLogsHref(contractId)}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Back to daily logs
          </Link>
        </CardContent>
      </Card>
    );
  }

  const site = sites.currentData?.data.find(
    ({ id }) => id === log.contractSiteId,
  );
  const draft = log.status === ESiteDailyLogStatus.DRAFT;
  const canWrite = permissions.canWriteLogs;
  const openCorrection = log.versions.find(
    (version) =>
      version.version > log.version &&
      version.status === ESiteDailyLogStatus.DRAFT,
  );
  const pending =
    submitState.isLoading || discardState.isLoading || correctState.isLoading;
  const error = submitState.error ?? discardState.error ?? correctState.error;

  async function confirm() {
    if (step === "correct" && !reason.trim()) {
      setMissingReason(true);
      return;
    }
    if (step === "submit") {
      const result = await submitLog(scope);
      if (!("error" in result))
        notifySuccess("Daily log submitted", formatCalendarDate(log!.logDate));
    } else if (step === "discard") {
      const result = await discardLog(scope);
      if (!("error" in result)) {
        notifySuccess("Draft discarded", formatCalendarDate(log!.logDate));
        router.push(dailyLogsHref(contractId));
      }
    } else if (step === "correct") {
      const result = await correctLog({
        ...scope,
        body: { reason: reason.trim() },
      });
      if ("data" in result && result.data) {
        notifySuccess("Correction started", `Version ${result.data.version}`);
        router.push(dailyLogHref(contractId, result.data.id));
      }
    }
    setStep(null);
    setReason("");
  }

  async function downloadAttachment(documentId: string, versionId: string) {
    try {
      const { url } = await download({
        companyId,
        contractId,
        documentId,
        versionId,
      }).unwrap();
      window.location.assign(url);
    } catch (problem) {
      notifyError(
        problem,
        "The file couldn't be downloaded.",
        "Download failed",
      );
    }
  }

  return (
    <div className="space-y-4">
      <Link
        href={dailyLogsHref(contractId)}
        className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
      >
        <RiArrowLeftLine aria-hidden="true" className="size-4" />
        All daily logs
      </Link>
      <ProjectStatusNotice notice={permissions.statusNotice} />

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {site ? `${site.siteCode} · ${site.name}` : "Site"}
              </p>
              <CardTitle>
                <h2 className="type-section-title">
                  {formatCalendarDate(log.logDate)}
                </h2>
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <DailyLogStatus status={log.status} />
                <span className="text-xs text-muted-foreground">
                  Version {log.version}
                </span>
              </div>
            </div>
            {canWrite ? (
              <div className="flex flex-wrap gap-2">
                {draft ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEditing(true)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStep("discard")}
                    >
                      Discard draft
                    </Button>
                    <Button type="button" onClick={() => setStep("submit")}>
                      Submit
                    </Button>
                  </>
                ) : log.status === ESiteDailyLogStatus.SUBMITTED &&
                  !openCorrection ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep("correct")}
                  >
                    Correct this log
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>
                {getApiErrorMessage(error, "That couldn't be done.")}
              </AlertDescription>
            </Alert>
          ) : null}
          {log.correctionReason ? (
            <Alert>
              <AlertTitle>Corrects version {log.version - 1}</AlertTitle>
              <AlertDescription className="whitespace-pre-line">
                {log.correctionReason}
              </AlertDescription>
            </Alert>
          ) : null}
          {log.status === ESiteDailyLogStatus.SUPERSEDED ? (
            <Alert>
              <AlertDescription>
                A later version corrects this log; it is kept on file as it was
                submitted.
              </AlertDescription>
            </Alert>
          ) : null}
          {openCorrection && canWrite ? (
            <Alert>
              <AlertDescription>
                A correction is being written.{" "}
                <Link
                  href={dailyLogHref(contractId, openCorrection.id)}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  Open version {openCorrection.version}
                </Link>
              </AlertDescription>
            </Alert>
          ) : null}
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Detail label="Weather">
              {humanizeEnumValue(log.weatherCondition)}
            </Detail>
            <Detail label="Temperature">
              {log.temperatureCelsius === null
                ? "Not recorded"
                : `${log.temperatureCelsius} °C`}
            </Detail>
            <Detail label="Lost to weather">
              {formatMinutes(log.weatherDelayMinutes)}
            </Detail>
            <Detail label="Other delays">
              {formatMinutes(log.delayMinutes)}
            </Detail>
            <Detail
              label="Cause of delays"
              className="sm:col-span-2 lg:col-span-4"
            >
              <Prose text={log.delayCause} />
            </Detail>
            <Detail label="Work performed" className="sm:col-span-2">
              <Prose text={log.workPerformed} />
            </Detail>
            <Detail label="Work planned next" className="sm:col-span-2">
              <Prose text={log.workPlannedNext} />
            </Detail>
            <Detail label="Issues" className="sm:col-span-2 lg:col-span-4">
              <Prose text={log.issuesAndDelays} />
            </Detail>
          </dl>
          <p className="text-xs text-muted-foreground">
            {log.submittedAt
              ? `Submitted ${formatDateTime(log.submittedAt, { timeZone })}.`
              : "Not submitted yet."}
          </p>
        </CardContent>
      </Card>

      <LineTable
        title={`Labour (${log.workerCount} worker${log.workerCount === 1 ? "" : "s"}, ${formatMinutes(log.labourMinutes)} in all)`}
        headers={["Trade", "Workers", "Hours each", "Remarks"]}
        rows={log.labour.map((line) => [
          line.trade,
          String(line.workerCount),
          formatMinutes(line.minutesWorked),
          line.remarks ?? "",
        ])}
      />
      <LineTable
        title="Equipment"
        headers={[
          "Equipment",
          "Tag",
          "Quantity",
          "Operated",
          "Idle",
          "Condition",
        ]}
        rows={log.equipment.map((line) => [
          line.equipmentName,
          line.equipmentTag ?? "",
          String(line.quantity),
          formatMinutes(line.minutesOperated),
          formatMinutes(line.minutesIdle),
          humanizeEnumValue(line.condition),
        ])}
      />
      <LineTable
        title="Visitors"
        headers={["Name", "Organisation", "Purpose", "Arrived", "Left"]}
        rows={log.visitors.map((line) => [
          `${line.firstName} ${line.lastName}`,
          line.organization ?? "",
          line.purpose ?? "",
          line.timeIn,
          line.timeOut ?? "",
        ])}
      />

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Photos and documents</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {log.attachments.length ? (
            <ul className="space-y-2">
              {log.attachments.map((attachment) => (
                <li
                  key={attachment.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block font-medium break-words">
                      {attachment.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {attachment.fileName} · version {attachment.versionNumber}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={downloadState.isLoading}
                    aria-label={`Download ${attachment.title}`}
                    onClick={() =>
                      void downloadAttachment(
                        attachment.documentId,
                        attachment.documentVersionId,
                      )
                    }
                  >
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None attached.</p>
          )}
        </CardContent>
      </Card>

      {log.versions.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Versions</h2>
            </CardTitle>
            <CardDescription>
              Every version stays on file; corrections never change an earlier
              one.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="space-y-2 text-sm">
              {log.versions.map((version) => (
                <li
                  key={version.id}
                  className="flex flex-wrap items-center gap-2"
                >
                  {version.id === log.id ? (
                    <span className="font-medium">
                      Version {version.version} (this one)
                    </span>
                  ) : (
                    <Link
                      href={dailyLogHref(contractId, version.id)}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      Version {version.version}
                    </Link>
                  )}
                  <DailyLogStatus status={version.status} />
                  {version.correctionReason ? (
                    <span className="text-muted-foreground">
                      {version.correctionReason}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      ) : null}

      <DailyLogSheet
        project={project}
        open={editing}
        log={log}
        onClose={() => setEditing(false)}
      />
      {step ? (
        <ConfirmDialog
          open
          title={
            step === "submit"
              ? "Submit this daily log?"
              : step === "discard"
                ? "Discard this draft?"
                : "Correct this daily log?"
          }
          description={
            step === "submit"
              ? "The client can then read it, and it can only be changed by submitting a corrected version."
              : step === "discard"
                ? "The draft is deleted. It was never submitted, so it isn't a record."
                : "A new version starts as a copy of this one. Once you submit it, it replaces this version, which stays on file."
          }
          confirmLabel={
            step === "submit"
              ? "Submit"
              : step === "discard"
                ? "Discard"
                : "Start correction"
          }
          pendingLabel="Saving…"
          isPending={pending}
          destructive={step === "discard"}
          onConfirm={() => void confirm()}
          onCancel={() => setStep(null)}
        >
          {step === "correct" ? (
            <FormField
              id={`daily-log-${log.id}-correction`}
              label="What needs correcting"
              required
              error={
                missingReason ? "Say why the log needs correcting." : undefined
              }
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={3}
                  maxLength={2000}
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setMissingReason(false);
                  }}
                />
              )}
            </FormField>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function LineTable({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: string[][];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" aria-label={title}>
              <thead>
                <tr className="text-start text-xs text-muted-foreground">
                  {headers.map((header) => (
                    <th
                      key={header}
                      scope="col"
                      className="pb-2 text-start font-medium"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index} className="border-t">
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="py-2 pe-3 break-words">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">None recorded.</p>
        )}
      </CardContent>
    </Card>
  );
}
