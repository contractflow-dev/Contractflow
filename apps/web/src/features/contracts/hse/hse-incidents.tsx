"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { RiAddLine } from "@remixicon/react";
import {
  EHseIncidentStatus,
  EHseIncidentType,
  EHseSeverity,
} from "@contractflow/contracts-schema";
import { Alert, AlertDescription } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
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
import { DateTimePicker } from "@/components/forms/date-picker";
import {
  DataTable,
  DataTableEmpty,
  type DataTableColumn,
} from "@/components/data-table/data-table";
import { DataTableFilters } from "@/components/data-table/data-table-filters";
import { ListCard } from "@/components/data-table/list-card";
import {
  DataTableSearch,
  DataTableToolbar,
} from "@/components/data-table/data-table-toolbar";
import {
  FormField,
  FormGrid,
  FormSection,
  RequiredFieldsNote,
} from "@/components/forms/form-field";
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatDateTime } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import {
  useGetHseSitesQuery,
  useGetIncidentsQuery,
  useReportIncidentMutation,
  type HseIncident,
  type HseIncidentDetail,
} from "@/services/incidentsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { FormSheet, ProjectStatusNotice } from "../project/project-ui";
import {
  INCIDENT_STATUS,
  INCIDENT_TYPE,
  SEVERITY,
  incidentNextStep,
  INCIDENT_SIDES,
  isoToLocalDateTime,
  localDateTimeToIso,
  type IncidentContext,
} from "./incident-rules";

export function incidentHref(
  contractId: string,
  workspace: IncidentContext["workspace"],
  incidentId: string,
) {
  return `${contractWorkspaceHref(contractId, workspace, "incidents")}/${incidentId}`;
}

export function IncidentStatus({
  incident,
}: {
  incident: Pick<HseIncident, "status">;
}) {
  const { label, tone } = INCIDENT_STATUS[incident.status];
  return (
    <Badge variant={TONE_VARIANT[tone]} data-status={incident.status}>
      {label}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: EHseSeverity }) {
  const { label, tone } = SEVERITY[severity];
  return (
    <Badge variant={TONE_VARIANT[tone]} className="font-normal">
      {label}
    </Badge>
  );
}

/**
 * The contract's incidents, newest first. HSE roles and site staff report
 * them; the HSE workspace shows them in full.
 */
export function HseIncidents({
  incidents: context,
}: {
  incidents: IncidentContext;
}) {
  const { companyId, contractId, permissions, workspace } = context;
  const router = useRouter();
  const timeZone = useUserTimeZone();
  const sides = INCIDENT_SIDES;
  const pagination = usePagination(20);
  const [status, setStatus] = useState<EHseIncidentStatus | "">("");
  const [severity, setSeverity] = useState<EHseSeverity | "">("");
  const [search, setSearch] = useState("");
  const [reporting, setReporting] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  const list = useGetIncidentsQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    ...(status ? { status } : {}),
    ...(severity ? { severity } : {}),
    ...(term ? { search: term } : {}),
  });
  useKeepPageInRange(list.currentData?.meta, pagination.setPage);
  const filtered = Boolean(status || severity || term);

  const columns: ReadonlyArray<DataTableColumn<HseIncident>> = [
    {
      id: "incident",
      header: "Incident",
      wrap: true,
      className: "min-w-52",
      cell: (incident) => (
        <>
          <Link
            href={incidentHref(contractId, workspace, incident.id)}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {incident.referenceNumber} · {INCIDENT_TYPE[incident.incidentType]}
          </Link>
          <span className="block text-xs text-muted-foreground">
            {incident.siteName} · {incident.locationDetail}
          </span>
        </>
      ),
    },
    {
      id: "severity",
      header: "Severity",
      cell: (incident) => (
        <span className="flex flex-wrap gap-1">
          <SeverityBadge severity={incident.severity} />
          {incident.isNotifiable ? (
            <Badge variant="outline" className="font-normal">
              Notifiable
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      wrap: true,
      cell: (incident) => (
        <div className="space-y-1">
          <IncidentStatus incident={incident} />
          <span className="block text-xs text-muted-foreground">
            {incidentNextStep(incident, sides)}
          </span>
        </div>
      ),
    },
    {
      id: "occurred",
      header: "Happened",
      hideBelow: "md",
      cell: (incident) => formatDateTime(incident.occurredAt, { timeZone }),
    },
    {
      id: "actions",
      header: "Open actions",
      numeric: true,
      hideBelow: "lg",
      cell: (incident) => incident.openActionCount,
    },
  ];

  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <ListCard
        title="Incidents"
        description={
          workspace === "hse"
            ? `Accidents, near misses and hazards on the contract's sites. The ${sides.contractor}'s HSE team investigates each one; the ${sides.client}'s HSE Manager closes it.`
            : "Report accidents, near misses and hazards on site. The HSE teams investigate them; the people involved are shown to HSE roles only."
        }
        action={
          permissions.canReport ? (
            <Button type="button" onClick={() => setReporting(true)}>
              <RiAddLine aria-hidden="true" data-icon="inline-start" />
              Report an incident
            </Button>
          ) : null
        }
      >
        <DataTableToolbar>
          <DataTableSearch
            id="incident-search"
            label="Search incidents"
            formLabel="Incidents"
            placeholder="Reference"
            value={search}
            onChange={(value) => {
              setSearch(value);
              pagination.resetPage();
            }}
            onSubmit={(event) => event.preventDefault()}
            onClear={() => setSearch("")}
          />
          <DataTableFilters
            label="incidents"
            fields={[
              {
                kind: "select",
                id: "status",
                group: "Incident",
                label: "Status",
                value: status,
                options: [
                  { value: "", label: "Any status" },
                  ...Object.values(EHseIncidentStatus).map((value) => ({
                    value,
                    label: INCIDENT_STATUS[value].label,
                  })),
                ],
              },
              {
                kind: "select",
                id: "severity",
                group: "Incident",
                label: "Severity",
                value: severity,
                options: [
                  { value: "", label: "Any severity" },
                  ...Object.values(EHseSeverity).map((value) => ({
                    value,
                    label: SEVERITY[value].label,
                  })),
                ],
              },
            ]}
            onApply={(next) => {
              setStatus(next.status as EHseIncidentStatus | "");
              setSeverity(next.severity as EHseSeverity | "");
              pagination.resetPage();
            }}
          />
        </DataTableToolbar>
        <DataTable
          label="Incidents"
          columns={columns}
          rows={list.currentData?.data ?? []}
          getRowKey={(incident) => incident.id}
          isLoading={list.isLoading}
          loadingLabel="Loading incidents…"
          error={
            list.error
              ? getApiErrorMessage(list.error, "Unable to load the incidents.")
              : null
          }
          onRetry={() => void list.refetch()}
          empty={
            filtered ? (
              <DataTableEmpty
                title="No incidents match"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      setStatus("");
                      setSeverity("");
                      pagination.resetPage();
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <DataTableEmpty
                title="No incidents reported"
                description="Report an accident, near miss or hazard as soon as it happens."
              />
            )
          }
          pagination={
            list.currentData
              ? {
                  meta: list.currentData.meta,
                  itemLabel: "incidents",
                  isFetching: list.isFetching,
                  onPageChange: pagination.setPage,
                  onPageSizeChange: pagination.setLimit,
                }
              : undefined
          }
        />
      </ListCard>
      <ReportIncidentSheet
        context={context}
        open={reporting}
        onClose={() => setReporting(false)}
        onSaved={(saved) =>
          router.push(incidentHref(contractId, workspace, saved.id))
        }
      />
    </div>
  );
}

interface ReportValues {
  contractSiteId: string;
  incidentType: EHseIncidentType;
  severity: EHseSeverity;
  occurredAt: string;
  locationDetail: string;
  description: string;
  immediateActionTaken: string;
  isNotifiable: boolean;
}

/** The report's request, or the errors to show. */
export function toReportRequest(values: ReportValues, now = new Date()) {
  const errors: Record<string, string> = {};
  if (!values.contractSiteId) errors.contractSiteId = "Choose the site.";
  const occurredAt = localDateTimeToIso(values.occurredAt);
  if (!occurredAt) errors.occurredAt = "Enter when it happened.";
  else if (new Date(occurredAt).getTime() > now.getTime() + 60_000)
    errors.occurredAt = "It can't have happened in the future.";
  if (!values.locationDetail.trim())
    errors.locationDetail = "Say where on the site.";
  if (!values.description.trim())
    errors.description = "Describe what happened.";
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      contractSiteId: values.contractSiteId,
      incidentType: values.incidentType,
      severity: values.severity,
      occurredAt: occurredAt!,
      locationDetail: values.locationDetail.trim(),
      description: values.description.trim(),
      immediateActionTaken: values.immediateActionTaken.trim(),
      isNotifiable: values.isNotifiable,
    },
  };
}

function ReportIncidentSheet({
  context,
  open,
  onClose,
  onSaved,
}: {
  context: IncidentContext;
  open: boolean;
  onClose: () => void;
  onSaved: (incident: HseIncidentDetail) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <FormSheet open={open} busy={busy} onClose={onClose}>
      <ReportIncidentForm
        context={context}
        onBusyChange={setBusy}
        onDone={(saved) => {
          if (saved) onSaved(saved);
          onClose();
        }}
      />
    </FormSheet>
  );
}

function ReportIncidentForm({
  context,
  onBusyChange,
  onDone,
}: {
  context: IncidentContext;
  onBusyChange: (busy: boolean) => void;
  onDone: (saved: HseIncidentDetail | null) => void;
}) {
  const id = useId();
  const { companyId, contractId } = context;
  const sites = useGetHseSitesQuery({ companyId, contractId });
  const [report, state] = useReportIncidentMutation();
  const [values, setValues] = useState<ReportValues>(() => ({
    contractSiteId: "",
    incidentType: EHseIncidentType.ACCIDENT,
    severity: EHseSeverity.MINOR,
    occurredAt: isoToLocalDateTime(new Date().toISOString()),
    locationDetail: "",
    description: "",
    immediateActionTaken: "",
    isNotifiable: false,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const siteList = sites.currentData ?? [];
  const siteId =
    values.contractSiteId || (siteList.length === 1 ? siteList[0].id : "");

  function set<K extends keyof ReportValues>(key: K, value: ReportValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const built = toReportRequest({ ...values, contractSiteId: siteId });
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    const result = await report({ companyId, contractId, body: built.request });
    onBusyChange(false);
    if ("data" in result && result.data) {
      notifySuccess("Incident reported", result.data.referenceNumber);
      onDone(result.data);
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex min-h-full flex-col"
      aria-label="Report an incident"
    >
      <SheetHeader className="border-b">
        <SheetTitle>Report an incident</SheetTitle>
        <SheetDescription>
          Say what happened. The HSE teams investigate it and record the people
          involved; don&apos;t put names or injury details here.
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 p-4">
        <RequiredFieldsNote />
        {state.error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {getApiErrorMessage(
                state.error,
                "The incident couldn't be reported.",
              )}
            </AlertDescription>
          </Alert>
        ) : null}
        <FormSection legend="What happened">
          <FormGrid columns={2}>
            <FormField
              id={`${id}-site`}
              label="Site"
              required
              error={errors.contractSiteId}
            >
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={siteId}
                  onChange={(event) =>
                    set("contractSiteId", event.target.value)
                  }
                >
                  <NativeSelectOption value="">
                    Choose a site
                  </NativeSelectOption>
                  {siteList.map((site) => (
                    <NativeSelectOption key={site.id} value={site.id}>
                      {site.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField
              id={`${id}-occurred`}
              label="When it happened"
              required
              error={errors.occurredAt}
            >
              {(control) => (
                <DateTimePicker
                  {...control}
                  timeLabel="Time it happened"
                  value={values.occurredAt}
                  onValueChange={(value) => set("occurredAt", value)}
                />
              )}
            </FormField>
            <FormField id={`${id}-type`} label="Type" required>
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.incidentType}
                  onChange={(event) =>
                    set("incidentType", event.target.value as EHseIncidentType)
                  }
                >
                  {Object.values(EHseIncidentType).map((type) => (
                    <NativeSelectOption key={type} value={type}>
                      {INCIDENT_TYPE[type]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField id={`${id}-severity`} label="Severity" required>
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.severity}
                  onChange={(event) =>
                    set("severity", event.target.value as EHseSeverity)
                  }
                >
                  {Object.values(EHseSeverity).map((value) => (
                    <NativeSelectOption key={value} value={value}>
                      {SEVERITY[value].label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          </FormGrid>
          <FormGrid columns={1}>
            <FormField
              id={`${id}-location`}
              label="Where on the site"
              required
              error={errors.locationDetail}
            >
              {(control) => (
                <Input
                  {...control}
                  maxLength={255}
                  value={values.locationDetail}
                  onChange={(event) =>
                    set("locationDetail", event.target.value)
                  }
                />
              )}
            </FormField>
            <FormField
              id={`${id}-description`}
              label="What happened"
              required
              error={errors.description}
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={4}
                  maxLength={10_000}
                  value={values.description}
                  onChange={(event) => set("description", event.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-immediate`}
              label="Action taken straight away"
              optional
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={3}
                  maxLength={10_000}
                  value={values.immediateActionTaken}
                  onChange={(event) =>
                    set("immediateActionTaken", event.target.value)
                  }
                />
              )}
            </FormField>
          </FormGrid>
          <label
            htmlFor={`${id}-notifiable`}
            className="flex items-start gap-3 text-sm"
          >
            <Checkbox
              id={`${id}-notifiable`}
              checked={values.isNotifiable}
              onCheckedChange={(checked) =>
                set("isNotifiable", checked === true)
              }
            />
            <span>
              It must be reported to an authority
              <span className="block text-xs text-muted-foreground">
                Such as a fatality or serious injury. It can&apos;t be closed
                until the report is recorded.
              </span>
            </span>
          </label>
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
          {state.isLoading ? "Saving…" : "Report incident"}
        </Button>
      </SheetFooter>
    </form>
  );
}
