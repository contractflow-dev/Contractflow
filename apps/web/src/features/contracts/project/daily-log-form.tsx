"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { RiAddLine, RiDeleteBinLine } from "@remixicon/react";
import {
  EEquipmentCondition,
  EWeatherCondition,
} from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Input } from "@workspace/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select";
import {
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet";
import { Textarea } from "@workspace/ui/components/textarea";
import {
  FormField,
  FormGrid,
  FormSection,
  RequiredFieldsNote,
} from "@/components/forms/form-field";
import { getApiErrorMessage } from "@/lib/apiError";
import { humanizeEnumValue } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import {
  useCreateDailyLogMutation,
  useGetProjectSitesQuery,
  useLazyGetDailyLogCopyForwardQuery,
  useUpdateDailyLogMutation,
  type CreateSiteDailyLogRequest,
  type SiteDailyLogDetail,
} from "@/services/dailyLogsApi";
import { useGetContractDocumentsQuery } from "@/services/documentsApi";
import { DOCUMENT_CATEGORY_LABELS } from "../document-files";
import { hoursToMinutes, minutesToHours } from "./daily-log-rules";
import {
  EvidenceUpload,
  isEligibleEvidence,
} from "./milestone-submission-form";
import { FormSheet, type ProjectContext } from "./project-ui";

interface LabourRow {
  trade: string;
  workers: string;
  hours: string;
  remarks: string;
}
interface EquipmentRow {
  name: string;
  tag: string;
  quantity: string;
  operated: string;
  idle: string;
  condition: EEquipmentCondition;
}
interface VisitorRow {
  firstName: string;
  lastName: string;
  organization: string;
  purpose: string;
  timeIn: string;
  timeOut: string;
}

export interface DailyLogValues {
  siteId: string;
  logDate: string;
  weather: EWeatherCondition;
  temperature: string;
  weatherDelay: string;
  delay: string;
  delayCause: string;
  workPerformed: string;
  workPlannedNext: string;
  issues: string;
  labour: LabourRow[];
  equipment: EquipmentRow[];
  visitors: VisitorRow[];
  attachments: string[];
}

const emptyLabour = (): LabourRow => ({
  trade: "",
  workers: "",
  hours: "",
  remarks: "",
});
const emptyEquipment = (): EquipmentRow => ({
  name: "",
  tag: "",
  quantity: "1",
  operated: "",
  idle: "",
  condition: EEquipmentCondition.GOOD,
});
const emptyVisitor = (): VisitorRow => ({
  firstName: "",
  lastName: "",
  organization: "",
  purpose: "",
  timeIn: "",
  timeOut: "",
});

function initialValues(
  log: SiteDailyLogDetail | null,
  defaults: { siteId?: string; logDate?: string },
): DailyLogValues {
  if (!log) {
    return {
      siteId: defaults.siteId ?? "",
      logDate: defaults.logDate ?? "",
      weather: EWeatherCondition.CLEAR,
      temperature: "",
      weatherDelay: "",
      delay: "",
      delayCause: "",
      workPerformed: "",
      workPlannedNext: "",
      issues: "",
      labour: [],
      equipment: [],
      visitors: [],
      attachments: [],
    };
  }
  return {
    siteId: log.contractSiteId,
    logDate: log.logDate,
    weather: log.weatherCondition,
    temperature:
      log.temperatureCelsius === null ? "" : String(log.temperatureCelsius),
    weatherDelay: minutesToHours(log.weatherDelayMinutes),
    delay: minutesToHours(log.delayMinutes),
    delayCause: log.delayCause ?? "",
    workPerformed: log.workPerformed,
    workPlannedNext: log.workPlannedNext ?? "",
    issues: log.issuesAndDelays ?? "",
    labour: log.labour.map((line) => ({
      trade: line.trade,
      workers: String(line.workerCount),
      hours: minutesToHours(line.minutesWorked),
      remarks: line.remarks ?? "",
    })),
    equipment: log.equipment.map((line) => ({
      name: line.equipmentName,
      tag: line.equipmentTag ?? "",
      quantity: String(line.quantity),
      operated: minutesToHours(line.minutesOperated),
      idle: minutesToHours(line.minutesIdle),
      condition: line.condition,
    })),
    visitors: log.visitors.map((line) => ({
      firstName: line.firstName,
      lastName: line.lastName,
      organization: line.organization ?? "",
      purpose: line.purpose ?? "",
      timeIn: line.timeIn,
      timeOut: line.timeOut ?? "",
    })),
    attachments: log.attachments.map(({ documentId }) => documentId),
  };
}

const whole = (text: string, min: number) => {
  const value = text.trim();
  return /^\d{1,5}$/.test(value) && Number(value) >= min ? Number(value) : null;
};

/** The request for the form's values, or the errors to show. */
export function toDailyLogRequest(
  values: DailyLogValues,
):
  | { request: CreateSiteDailyLogRequest; errors?: undefined }
  | { request?: undefined; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!values.siteId) errors.siteId = "Choose the site.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.logDate))
    errors.logDate = "Choose the day.";
  if (!values.workPerformed.trim())
    errors.workPerformed = "Describe the work done.";
  const temperature = values.temperature.trim();
  if (temperature && !/^-?\d{1,2}$/.test(temperature)) {
    errors.temperature = "Enter whole degrees, such as 31.";
  }
  const weatherDelay = hoursToMinutes(values.weatherDelay);
  if (weatherDelay === null) errors.weatherDelay = "Enter hours, such as 1.5.";
  const delay = hoursToMinutes(values.delay);
  if (delay === null) errors.delay = "Enter hours, such as 0.75.";

  const labour = values.labour.map((row, index) => {
    const workers = whole(row.workers, 1);
    const minutes = hoursToMinutes(row.hours);
    if (!row.trade.trim() || workers === null || minutes === null) {
      errors[`labour.${index}`] =
        "Give the trade, the number of workers and hours each.";
    }
    return {
      trade: row.trade.trim(),
      workerCount: workers ?? 0,
      minutesWorked: minutes ?? 0,
      remarks: row.remarks.trim() || null,
    };
  });
  const equipment = values.equipment.map((row, index) => {
    const quantity = whole(row.quantity, 1);
    const operated = hoursToMinutes(row.operated);
    const idle = hoursToMinutes(row.idle);
    if (
      !row.name.trim() ||
      quantity === null ||
      operated === null ||
      idle === null
    ) {
      errors[`equipment.${index}`] =
        "Give the equipment, how many, and hours operated and idle.";
    } else if (operated + idle > 1440) {
      errors[`equipment.${index}`] =
        "Operated and idle can't add up to more than 24 hours.";
    }
    return {
      equipmentName: row.name.trim(),
      equipmentTag: row.tag.trim() || null,
      quantity: quantity ?? 0,
      minutesOperated: operated ?? 0,
      minutesIdle: idle ?? 0,
      condition: row.condition,
      remarks: null,
    };
  });
  const visitors = values.visitors.map((row, index) => {
    if (!row.firstName.trim() || !row.lastName.trim() || !row.timeIn) {
      errors[`visitors.${index}`] = "Give the visitor's name and arrival time.";
    } else if (row.timeOut && row.timeOut < row.timeIn) {
      errors[`visitors.${index}`] = "A visitor can't leave before arriving.";
    }
    return {
      firstName: row.firstName.trim(),
      lastName: row.lastName.trim(),
      organization: row.organization.trim() || null,
      purpose: row.purpose.trim() || null,
      timeIn: row.timeIn,
      timeOut: row.timeOut || null,
    };
  });
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      contractSiteId: values.siteId,
      logDate: values.logDate,
      weatherCondition: values.weather,
      temperatureCelsius: temperature ? Number(temperature) : null,
      weatherDelayMinutes: weatherDelay ?? 0,
      delayMinutes: delay ?? 0,
      delayCause: values.delayCause.trim() || null,
      workPerformed: values.workPerformed.trim(),
      workPlannedNext: values.workPlannedNext.trim() || null,
      issuesAndDelays: values.issues.trim() || null,
      labour,
      equipment,
      visitors,
      attachments: values.attachments.map((documentId) => ({ documentId })),
    },
  };
}

/**
 * Writing or changing a draft daily log: the contractor's Project Lead or
 * Site Supervisor. Saved as a draft; submitted from its page.
 */
export function DailyLogSheet({
  project,
  open,
  log,
  defaults = {},
  onClose,
  onSaved,
}: {
  project: ProjectContext;
  open: boolean;
  log: SiteDailyLogDetail | null;
  defaults?: { siteId?: string; logDate?: string };
  onClose: () => void;
  onSaved?: (log: SiteDailyLogDetail) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <FormSheet open={open} busy={busy} onClose={onClose}>
      <DailyLogForm
        project={project}
        log={log}
        defaults={defaults}
        onBusyChange={setBusy}
        onDone={(saved) => {
          if (saved) onSaved?.(saved);
          onClose();
        }}
      />
    </FormSheet>
  );
}

function DailyLogForm({
  project,
  log,
  defaults,
  onBusyChange,
  onDone,
}: {
  project: ProjectContext;
  log: SiteDailyLogDetail | null;
  defaults: { siteId?: string; logDate?: string };
  onBusyChange: (busy: boolean) => void;
  onDone: (saved: SiteDailyLogDetail | null) => void;
}) {
  const id = useId();
  const { companyId, contractId } = project;
  const [values, setValues] = useState(() => initialValues(log, defaults));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [create, createState] = useCreateDailyLogMutation();
  const [update, updateState] = useUpdateDailyLogMutation();
  const [loadPrevious, previous] = useLazyGetDailyLogCopyForwardQuery();
  const state = log ? updateState : createState;
  const sites = useGetProjectSitesQuery({ companyId, contractId });
  const documents = useGetContractDocumentsQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
  });
  const eligible = (documents.currentData?.data ?? []).filter((document) =>
    isEligibleEvidence(document, companyId),
  );
  const activeSites = (sites.currentData?.data ?? []).filter(
    (site) => site.status === "active" || site.id === values.siteId,
  );

  function set<K extends keyof DailyLogValues>(
    key: K,
    value: DailyLogValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }
  function setRow<K extends "labour" | "equipment" | "visitors">(
    key: K,
    index: number,
    patch: Partial<DailyLogValues[K][number]>,
  ) {
    setValues((current) => ({
      ...current,
      [key]: current[key].map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    }));
  }
  function removeRow(key: "labour" | "equipment" | "visitors", index: number) {
    setValues((current) => ({
      ...current,
      [key]: current[key].filter((_row, i) => i !== index),
    }));
  }

  async function copyForward() {
    if (!values.siteId || !values.logDate) {
      setErrors({ siteId: "Choose the site and day first." });
      return;
    }
    const result = await loadPrevious({
      companyId,
      contractId,
      contractSiteId: values.siteId,
      logDate: values.logDate,
    });
    const data = result.data;
    if (!data?.fromLogId) return;
    setValues((current) => ({
      ...current,
      labour: data.labour.map((line) => ({
        trade: line.trade,
        workers: String(line.workerCount),
        hours: minutesToHours(line.minutesWorked),
        remarks: line.remarks ?? "",
      })),
      equipment: data.equipment.map((line) => ({
        name: line.equipmentName,
        tag: line.equipmentTag ?? "",
        quantity: String(line.quantity),
        operated: minutesToHours(line.minutesOperated),
        idle: minutesToHours(line.minutesIdle),
        condition: line.condition,
      })),
    }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const built = toDailyLogRequest(values);
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    const result = log
      ? await update({
          companyId,
          contractId,
          logId: log.id,
          // The site and day are fixed once a log exists.
          body: withoutSiteAndDay(built.request),
        })
      : await create({ companyId, contractId, body: built.request });
    onBusyChange(false);
    if ("data" in result && result.data) {
      notifySuccess(
        log ? "Daily log saved" : "Daily log started",
        result.data.logDate,
      );
      onDone(result.data);
    }
  }

  const title = log
    ? log.supersedesLogId
      ? `Correct the log for ${log.logDate}`
      : `Edit the log for ${log.logDate}`
    : "Write a daily log";

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex min-h-full flex-col"
      aria-label={title}
    >
      <SheetHeader className="border-b">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>
          Saved as a draft only your company sees. Submit it from its page at
          the end of the day; once submitted it can only be corrected with a new
          version.
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 p-4">
        <RequiredFieldsNote />
        {state.error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {getApiErrorMessage(state.error, "The log couldn't be saved.")}
            </AlertDescription>
          </Alert>
        ) : null}

        <FormSection legend="Site and day">
          <FormGrid columns={2}>
            <FormField
              id={`${id}-site`}
              label="Site"
              required
              error={errors.siteId}
            >
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.siteId}
                  disabled={Boolean(log)}
                  onChange={(event) => set("siteId", event.target.value)}
                >
                  <NativeSelectOption value="">
                    Choose a site
                  </NativeSelectOption>
                  {activeSites.map((site) => (
                    <NativeSelectOption key={site.id} value={site.id}>
                      {site.siteCode} · {site.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField
              id={`${id}-day`}
              label="Day"
              required
              description={`In the contract's time zone (${project.contract.timezone}).`}
              error={errors.logDate}
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  value={values.logDate}
                  readOnly={Boolean(log)}
                  aria-readonly={Boolean(log) || undefined}
                  onChange={(event) => set("logDate", event.target.value)}
                />
              )}
            </FormField>
          </FormGrid>
        </FormSection>

        <FormSection legend="Weather and delays">
          <FormGrid columns={2}>
            <FormField id={`${id}-weather`} label="Weather" required>
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.weather}
                  onChange={(event) =>
                    set("weather", event.target.value as EWeatherCondition)
                  }
                >
                  {Object.values(EWeatherCondition).map((weather) => (
                    <NativeSelectOption key={weather} value={weather}>
                      {humanizeEnumValue(weather)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField
              id={`${id}-temperature`}
              label="Temperature (°C)"
              optional
              error={errors.temperature}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="numeric"
                  value={values.temperature}
                  onChange={(e) => set("temperature", e.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-weather-delay`}
              label="Lost to weather (hours)"
              optional
              error={errors.weatherDelay}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="decimal"
                  value={values.weatherDelay}
                  onChange={(e) => set("weatherDelay", e.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-delay`}
              label="Other delays (hours)"
              optional
              error={errors.delay}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="decimal"
                  value={values.delay}
                  onChange={(e) => set("delay", e.target.value)}
                />
              )}
            </FormField>
          </FormGrid>
          <FormField id={`${id}-delay-cause`} label="Cause of delays" optional>
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                value={values.delayCause}
                onChange={(e) => set("delayCause", e.target.value)}
              />
            )}
          </FormField>
        </FormSection>

        <FormSection legend="Work">
          <FormGrid columns={1}>
            <FormField
              id={`${id}-work`}
              label="Work performed"
              required
              error={errors.workPerformed}
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={4}
                  value={values.workPerformed}
                  onChange={(e) => set("workPerformed", e.target.value)}
                />
              )}
            </FormField>
            <FormField id={`${id}-next`} label="Work planned next" optional>
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  value={values.workPlannedNext}
                  onChange={(e) => set("workPlannedNext", e.target.value)}
                />
              )}
            </FormField>
            <FormField id={`${id}-issues`} label="Issues" optional>
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  value={values.issues}
                  onChange={(e) => set("issues", e.target.value)}
                />
              )}
            </FormField>
          </FormGrid>
        </FormSection>

        {!log ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={previous.isFetching}
              onClick={() => void copyForward()}
            >
              Copy labour and equipment from the previous day
            </Button>
            {previous.data && !previous.data.fromLogId ? (
              <span className="text-xs text-muted-foreground">
                No earlier submitted log for this site.
              </span>
            ) : null}
          </div>
        ) : null}

        <Lines
          legend="Labour"
          addLabel="Add a trade"
          onAdd={() => set("labour", [...values.labour, emptyLabour()])}
          rows={values.labour.map((row, index) => (
            <LineRow
              key={index}
              label={`Labour line ${index + 1}`}
              error={errors[`labour.${index}`]}
              onRemove={() => removeRow("labour", index)}
            >
              <Input
                aria-label="Trade"
                placeholder="Trade"
                value={row.trade}
                onChange={(e) =>
                  setRow("labour", index, { trade: e.target.value })
                }
              />
              <Input
                aria-label="Workers"
                placeholder="Workers"
                inputMode="numeric"
                value={row.workers}
                onChange={(e) =>
                  setRow("labour", index, { workers: e.target.value })
                }
              />
              <Input
                aria-label="Hours each"
                placeholder="Hours each"
                inputMode="decimal"
                value={row.hours}
                onChange={(e) =>
                  setRow("labour", index, { hours: e.target.value })
                }
              />
              <Input
                aria-label="Remarks"
                placeholder="Remarks"
                value={row.remarks}
                onChange={(e) =>
                  setRow("labour", index, { remarks: e.target.value })
                }
              />
            </LineRow>
          ))}
        />

        <Lines
          legend="Equipment"
          addLabel="Add equipment"
          onAdd={() =>
            set("equipment", [...values.equipment, emptyEquipment()])
          }
          rows={values.equipment.map((row, index) => (
            <LineRow
              key={index}
              label={`Equipment line ${index + 1}`}
              error={errors[`equipment.${index}`]}
              onRemove={() => removeRow("equipment", index)}
            >
              <Input
                aria-label="Equipment"
                placeholder="Equipment"
                value={row.name}
                onChange={(e) =>
                  setRow("equipment", index, { name: e.target.value })
                }
              />
              <Input
                aria-label="Tag"
                placeholder="Tag"
                value={row.tag}
                onChange={(e) =>
                  setRow("equipment", index, { tag: e.target.value })
                }
              />
              <Input
                aria-label="Quantity"
                placeholder="Quantity"
                inputMode="numeric"
                value={row.quantity}
                onChange={(e) =>
                  setRow("equipment", index, { quantity: e.target.value })
                }
              />
              <Input
                aria-label="Hours operated"
                placeholder="Hours operated"
                inputMode="decimal"
                value={row.operated}
                onChange={(e) =>
                  setRow("equipment", index, { operated: e.target.value })
                }
              />
              <Input
                aria-label="Hours idle"
                placeholder="Hours idle"
                inputMode="decimal"
                value={row.idle}
                onChange={(e) =>
                  setRow("equipment", index, { idle: e.target.value })
                }
              />
              <NativeSelect
                aria-label="Condition"
                className="w-full"
                value={row.condition}
                onChange={(e) =>
                  setRow("equipment", index, {
                    condition: e.target.value as EEquipmentCondition,
                  })
                }
              >
                {Object.values(EEquipmentCondition).map((condition) => (
                  <NativeSelectOption key={condition} value={condition}>
                    {humanizeEnumValue(condition)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </LineRow>
          ))}
        />

        <Lines
          legend="Visitors"
          addLabel="Add a visitor"
          onAdd={() => set("visitors", [...values.visitors, emptyVisitor()])}
          rows={values.visitors.map((row, index) => (
            <LineRow
              key={index}
              label={`Visitor ${index + 1}`}
              error={errors[`visitors.${index}`]}
              onRemove={() => removeRow("visitors", index)}
            >
              <Input
                aria-label="First name"
                placeholder="First name"
                value={row.firstName}
                onChange={(e) =>
                  setRow("visitors", index, { firstName: e.target.value })
                }
              />
              <Input
                aria-label="Last name"
                placeholder="Last name"
                value={row.lastName}
                onChange={(e) =>
                  setRow("visitors", index, { lastName: e.target.value })
                }
              />
              <Input
                aria-label="Organisation"
                placeholder="Organisation"
                value={row.organization}
                onChange={(e) =>
                  setRow("visitors", index, { organization: e.target.value })
                }
              />
              <Input
                aria-label="Purpose"
                placeholder="Purpose"
                value={row.purpose}
                onChange={(e) =>
                  setRow("visitors", index, { purpose: e.target.value })
                }
              />
              <Input
                aria-label="Arrived"
                type="time"
                value={row.timeIn}
                onChange={(e) =>
                  setRow("visitors", index, { timeIn: e.target.value })
                }
              />
              <Input
                aria-label="Left"
                type="time"
                value={row.timeOut}
                onChange={(e) =>
                  setRow("visitors", index, { timeOut: e.target.value })
                }
              />
            </LineRow>
          ))}
        />

        <FormSection
          legend="Photos and documents"
          description="Contract documents your company uploaded and shared with all parties."
        >
          {eligible.length ? (
            <ul className="space-y-2" aria-label="Documents you can attach">
              {eligible.map((document) => {
                const checkbox = `${id}-doc-${document.id}`;
                const on = values.attachments.includes(document.id);
                return (
                  <li key={document.id} className="rounded-xl border p-3">
                    <label
                      htmlFor={checkbox}
                      className="flex items-start gap-3 text-sm"
                    >
                      <Checkbox
                        id={checkbox}
                        checked={on}
                        onCheckedChange={(checked) =>
                          set(
                            "attachments",
                            checked === true
                              ? [...values.attachments, document.id]
                              : values.attachments.filter(
                                  (other) => other !== document.id,
                                ),
                          )
                        }
                      />
                      <span className="min-w-0">
                        <span className="block font-medium break-words">
                          {document.title}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {DOCUMENT_CATEGORY_LABELS[document.category]} ·{" "}
                          {document.currentVersion?.fileName}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No documents to attach yet. Upload one below.
            </p>
          )}
          <EvidenceUpload
            project={project}
            onBusyChange={onBusyChange}
            onUploaded={(documentId) =>
              set("attachments", [...values.attachments, documentId])
            }
          />
        </FormSection>
      </div>
      <SheetFooter className="sticky bottom-0 flex-row justify-end gap-2 border-t bg-popover">
        <Button
          type="button"
          variant="outline"
          onClick={() => onDone(null)}
          disabled={state.isLoading}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Saving…" : "Save draft"}
        </Button>
      </SheetFooter>
    </form>
  );
}

function Lines({
  legend,
  addLabel,
  rows,
  onAdd,
}: {
  legend: string;
  addLabel: string;
  rows: ReactNode[];
  onAdd: () => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      {rows.length ? (
        <ul className="space-y-2">{rows}</ul>
      ) : (
        <p className="text-sm text-muted-foreground">None recorded.</p>
      )}
      <Button type="button" variant="outline" size="sm" onClick={onAdd}>
        <RiAddLine aria-hidden="true" data-icon="inline-start" />
        {addLabel}
      </Button>
    </fieldset>
  );
}

function LineRow({
  label,
  error,
  onRemove,
  children,
}: {
  label: string;
  error?: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <li className="space-y-2 rounded-xl border p-3" aria-label={label}>
      <div className="grid gap-2 sm:grid-cols-2">{children}</div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onRemove}
        aria-label={`Remove ${label.toLowerCase()}`}
      >
        <RiDeleteBinLine aria-hidden="true" data-icon="inline-start" />
        Remove
      </Button>
    </li>
  );
}

function withoutSiteAndDay(
  request: CreateSiteDailyLogRequest,
): Omit<CreateSiteDailyLogRequest, "contractSiteId" | "logDate"> {
  const changes: Partial<CreateSiteDailyLogRequest> = { ...request };
  delete changes.contractSiteId;
  delete changes.logDate;
  return changes as Omit<
    CreateSiteDailyLogRequest,
    "contractSiteId" | "logDate"
  >;
}
