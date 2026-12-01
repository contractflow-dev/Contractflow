"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { RiAddLine } from "@remixicon/react";
import {
  EHseInspectionStatus,
  EHseInspectionType,
  EHseOverallResult,
} from "@contractflow/contracts-schema";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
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
import { TONE_VARIANT } from "@/components/status-badge/status-badge";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatCalendarDate } from "@/lib/format";
import {
  useGetInspectionsQuery,
  type HseInspection,
} from "@/services/inspectionsApi";
import { ProjectStatusNotice } from "../project/project-ui";
import { incidentSides, type IncidentContext } from "./incident-rules";
import { ScheduleInspectionSheet } from "./inspection-forms";
import {
  INSPECTION_STATUS,
  INSPECTION_TYPE,
  OVERALL_RESULT,
  inspectionHref,
  inspectionSide,
} from "./inspection-rules";

export function InspectionStatus({
  inspection,
}: {
  inspection: Pick<HseInspection, "status" | "overallResult">;
}) {
  const { label, tone } = INSPECTION_STATUS[inspection.status];
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant={TONE_VARIANT[tone]} data-status={inspection.status}>
        {label}
      </Badge>
      {inspection.overallResult ? (
        <Badge
          variant={TONE_VARIANT[OVERALL_RESULT[inspection.overallResult].tone]}
          className="font-normal"
        >
          {OVERALL_RESULT[inspection.overallResult].label}
        </Badge>
      ) : null}
    </span>
  );
}

/**
 * The contract's inspections, latest scheduled first: the viewer's side's
 * own, and the other side's once completed.
 */
export function HseInspections({
  incidents: context,
}: {
  incidents: IncidentContext;
}) {
  const { companyId, contractId, contract, permissions } = context;
  const router = useRouter();
  const sides = incidentSides(contract);
  const pagination = usePagination(20);
  const [status, setStatus] = useState<EHseInspectionStatus | "">("");
  const [type, setType] = useState<EHseInspectionType | "">("");
  const [result, setResult] = useState<EHseOverallResult | "">("");
  const [search, setSearch] = useState("");
  const [scheduling, setScheduling] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  const list = useGetInspectionsQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    ...(status ? { status } : {}),
    ...(type ? { inspectionType: type } : {}),
    ...(result ? { overallResult: result } : {}),
    ...(term ? { search: term } : {}),
  });
  useKeepPageInRange(list.currentData?.meta, pagination.setPage);
  const filtered = Boolean(status || type || result || term);

  const columns: ReadonlyArray<DataTableColumn<HseInspection>> = [
    {
      id: "inspection",
      header: "Inspection",
      wrap: true,
      className: "min-w-52",
      cell: (inspection) => (
        <>
          <Link
            href={inspectionHref(contractId, inspection.id)}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {inspection.referenceNumber} ·{" "}
            {INSPECTION_TYPE[inspection.inspectionType]}
          </Link>
          <span className="block text-xs text-muted-foreground">
            {inspection.siteName}
          </span>
        </>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (inspection) => <InspectionStatus inspection={inspection} />,
    },
    {
      id: "scheduled",
      header: "Scheduled",
      cell: (inspection) => formatCalendarDate(inspection.scheduledDate),
    },
    {
      id: "side",
      header: "Run by",
      hideBelow: "md",
      cell: (inspection) => inspectionSide(inspection, contract),
    },
    {
      id: "findings",
      header: "Non-compliant",
      numeric: true,
      hideBelow: "lg",
      cell: (inspection) =>
        `${inspection.nonCompliantCount} of ${inspection.findingCount}`,
    },
  ];

  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <ListCard
        title="Inspections"
        description={`Site inspections by either side's HSE team. You see your side's inspections, and the ${permissions.partyType === "awarded" ? sides.client : sides.contractor}'s once they are completed.`}
        action={
          permissions.canRunInspections ? (
            <Button type="button" onClick={() => setScheduling(true)}>
              <RiAddLine aria-hidden="true" data-icon="inline-start" />
              Schedule an inspection
            </Button>
          ) : null
        }
      >
        <DataTableToolbar>
          <DataTableSearch
            id="inspection-search"
            label="Search inspections"
            formLabel="Inspections"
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
            label="inspections"
            fields={[
              {
                kind: "select",
                id: "status",
                group: "Inspection",
                label: "Status",
                value: status,
                options: [
                  { value: "", label: "Any status" },
                  ...Object.values(EHseInspectionStatus).map((value) => ({
                    value,
                    label: INSPECTION_STATUS[value].label,
                  })),
                ],
              },
              {
                kind: "select",
                id: "type",
                group: "Inspection",
                label: "Type",
                value: type,
                options: [
                  { value: "", label: "Any type" },
                  ...Object.values(EHseInspectionType).map((value) => ({
                    value,
                    label: INSPECTION_TYPE[value],
                  })),
                ],
              },
              {
                kind: "select",
                id: "result",
                group: "Inspection",
                label: "Result",
                value: result,
                options: [
                  { value: "", label: "Any result" },
                  ...Object.values(EHseOverallResult).map((value) => ({
                    value,
                    label: OVERALL_RESULT[value].label,
                  })),
                ],
              },
            ]}
            onApply={(next) => {
              setStatus(next.status as EHseInspectionStatus | "");
              setType(next.type as EHseInspectionType | "");
              setResult(next.result as EHseOverallResult | "");
              pagination.resetPage();
            }}
          />
        </DataTableToolbar>
        <DataTable
          label="Inspections"
          columns={columns}
          rows={list.currentData?.data ?? []}
          getRowKey={(inspection) => inspection.id}
          isLoading={list.isLoading}
          loadingLabel="Loading inspections…"
          error={
            list.error
              ? getApiErrorMessage(
                  list.error,
                  "Unable to load the inspections.",
                )
              : null
          }
          onRetry={() => void list.refetch()}
          empty={
            filtered ? (
              <DataTableEmpty
                title="No inspections match"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      setStatus("");
                      setType("");
                      setResult("");
                      pagination.resetPage();
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <DataTableEmpty
                title="No inspections yet"
                description="Schedule an inspection of one of the contract's sites."
              />
            )
          }
          pagination={
            list.currentData
              ? {
                  meta: list.currentData.meta,
                  itemLabel: "inspections",
                  isFetching: list.isFetching,
                  onPageChange: pagination.setPage,
                  onPageSizeChange: pagination.setLimit,
                }
              : undefined
          }
        />
      </ListCard>
      <ScheduleInspectionSheet
        context={context}
        open={scheduling}
        onClose={() => setScheduling(false)}
        onSaved={(saved) => router.push(inspectionHref(contractId, saved.id))}
      />
    </div>
  );
}
