"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { RiAddLine } from "@remixicon/react";
import {
  EContractVariationCategory,
  EContractVariationStatus,
  type ContractVariationListQuery,
} from "@contractflow/contracts-schema";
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
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useKeepPageInRange, usePagination } from "@/hooks/use-pagination";
import { useUserTimeZone } from "@/hooks/use-user-time-zone";
import { getApiErrorMessage } from "@/lib/apiError";
import { formatDate } from "@/lib/format";
import {
  useGetContractVariationsQuery,
  type ContractVariation,
} from "@/services/variationsApi";
import { contractWorkspaceHref } from "../contract-workspaces";
import { ProjectStatusNotice, type ProjectContext } from "./project-ui";
import { VariationSheet } from "./variation-form";
import { VariationStatus, formatAmountChange } from "./variation-record";
import {
  VARIATION_CATEGORY,
  VARIATION_STATUS,
  canRaiseVariation,
  formatDays,
  nextStep,
} from "./variation-rules";

type Sort = NonNullable<ContractVariationListQuery["sort"]>;

export interface VariationFilterValues {
  status: EContractVariationStatus | "";
  category: EContractVariationCategory | "";
  sort: Sort;
}

export const NO_VARIATION_FILTERS: VariationFilterValues = {
  status: "",
  category: "",
  sort: "newest",
};

export function variationHref(contractId: string, variationId: string) {
  return `${contractWorkspaceHref(contractId, "project", "variations")}/${variationId}`;
}

/**
 * The contract's variations: the contractor's own drafts and every
 * submitted one, newest first. The Contractor Project Lead raises them.
 */
export function ProjectVariations({ project }: { project: ProjectContext }) {
  const { companyId, contractId, contract, permissions } = project;
  const router = useRouter();
  const timeZone = useUserTimeZone();
  const pagination = usePagination(20);
  const [values, setValues] = useState(NO_VARIATION_FILTERS);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  const variations = useGetContractVariationsQuery({
    companyId,
    contractId,
    page: pagination.page,
    limit: pagination.limit,
    sort: values.sort,
    ...(values.status ? { status: values.status } : {}),
    ...(values.category ? { category: values.category } : {}),
    ...(term ? { search: term } : {}),
  });
  useKeepPageInRange(variations.currentData?.meta, pagination.setPage);
  const filtered = Boolean(values.status || values.category || term);

  function update(next: Partial<VariationFilterValues>) {
    setValues((current) => ({ ...current, ...next }));
    pagination.resetPage();
  }

  const columns: ReadonlyArray<DataTableColumn<ContractVariation>> = [
    {
      id: "variation",
      header: "Variation",
      wrap: true,
      className: "min-w-52",
      cell: (variation) => (
        <>
          <Link
            href={variationHref(contractId, variation.id)}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {variation.referenceNumber} · {variation.title}
          </Link>
          <span className="block text-xs text-muted-foreground">
            {VARIATION_CATEGORY[variation.category].label}
          </span>
        </>
      ),
    },
    {
      id: "status",
      header: "Status",
      wrap: true,
      cell: (variation) => (
        <div className="space-y-1">
          <VariationStatus variation={variation} />
          <span className="block text-xs text-muted-foreground">
            {nextStep(variation)}
          </span>
        </div>
      ),
    },
    {
      id: "amount",
      header: "Value",
      numeric: true,
      cell: (variation) =>
        formatAmountChange(variation.amountDeltaMinor, variation.currencyCode),
    },
    {
      id: "time",
      header: "Time",
      hideBelow: "md",
      cell: (variation) => formatDays(variation.timeAdjustmentDays),
    },
    {
      id: "submitted",
      header: "Submitted",
      hideBelow: "lg",
      cell: (variation) =>
        variation.submittedAt
          ? formatDate(variation.submittedAt, { timeZone })
          : "Not yet",
    },
    {
      id: "approval",
      header: "Approval",
      hideBelow: "lg",
      wrap: true,
      cell: (variation) =>
        variation.requiresSecondApproval === null
          ? "Set on submission"
          : variation.requiresSecondApproval
            ? "Two approvals (10% threshold)"
            : "Client Project Manager",
    },
  ];

  return (
    <div className="space-y-4">
      <ProjectStatusNotice notice={permissions.statusNotice} />
      <ListCard
        title="Variations"
        description="Proposed changes to the contract's scope, value or end date. Only approved variations change the contract."
        action={
          canRaiseVariation(permissions, contract.status) ? (
            <Button type="button" onClick={() => setAdding(true)}>
              <RiAddLine aria-hidden="true" data-icon="inline-start" />
              Raise a variation
            </Button>
          ) : null
        }
      >
        <DataTableToolbar>
          <DataTableSearch
            id="variation-search"
            label="Search variations"
            formLabel="Variations"
            placeholder="Reference or title"
            value={search}
            onChange={(value) => {
              setSearch(value);
              pagination.resetPage();
            }}
            onSubmit={(event) => event.preventDefault()}
            onClear={() => setSearch("")}
          />
          <DataTableFilters
            label="variations"
            fields={[
              {
                kind: "select",
                id: "status",
                group: "Variation",
                label: "Status",
                value: values.status,
                options: [
                  { value: "", label: "Any status" },
                  ...Object.values(EContractVariationStatus).map((status) => ({
                    value: status,
                    label: VARIATION_STATUS[status].label,
                  })),
                ],
              },
              {
                kind: "select",
                id: "category",
                group: "Variation",
                label: "Category",
                value: values.category,
                options: [
                  { value: "", label: "Any category" },
                  ...Object.values(EContractVariationCategory).map(
                    (category) => ({
                      value: category,
                      label: VARIATION_CATEGORY[category].label,
                    }),
                  ),
                ],
              },
              {
                kind: "select",
                id: "sort",
                group: "Order",
                label: "Sort by",
                value: values.sort,
                resetValue: "newest",
                options: [
                  { value: "newest", label: "Newest first" },
                  { value: "oldest", label: "Oldest first" },
                  { value: "reference", label: "Reference" },
                  { value: "amount", label: "Largest change in value" },
                ],
              },
            ]}
            onApply={(next) =>
              update({
                status: next.status as VariationFilterValues["status"],
                category: next.category as VariationFilterValues["category"],
                sort: (next.sort || "newest") as Sort,
              })
            }
          />
        </DataTableToolbar>
        <DataTable
          label="Variations"
          columns={columns}
          rows={variations.currentData?.data ?? []}
          getRowKey={(variation) => variation.id}
          isLoading={variations.isLoading}
          loadingLabel="Loading variations…"
          error={
            variations.error
              ? getApiErrorMessage(
                  variations.error,
                  "Unable to load the variations.",
                )
              : null
          }
          onRetry={() => void variations.refetch()}
          empty={
            filtered ? (
              <DataTableEmpty
                title="No variations match"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSearch("");
                      update(NO_VARIATION_FILTERS);
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <DataTableEmpty
                title="No variations yet"
                description={
                  canRaiseVariation(permissions, contract.status)
                    ? "Raise a variation to propose a change to the contract."
                    : "The contractor's Project Lead raises variations; they appear here once submitted."
                }
              />
            )
          }
          pagination={
            variations.currentData
              ? {
                  meta: variations.currentData.meta,
                  itemLabel: "variations",
                  isFetching: variations.isFetching,
                  onPageChange: pagination.setPage,
                  onPageSizeChange: pagination.setLimit,
                }
              : undefined
          }
        />
      </ListCard>
      <VariationSheet
        project={project}
        open={adding}
        variation={null}
        onClose={() => setAdding(false)}
        onSaved={(saved) => router.push(variationHref(contractId, saved.id))}
      />
    </div>
  );
}
