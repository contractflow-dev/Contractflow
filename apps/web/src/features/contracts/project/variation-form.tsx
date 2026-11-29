"use client";

import { useId, useState, type FormEvent } from "react";
import {
  EContractVariationCategory,
  EContractVariationStatus,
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
import {
  formatMoneyMinor,
  minorToDecimalInput,
  parseDecimalToMinor,
} from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import { useGetContractDocumentsQuery } from "@/services/documentsApi";
import {
  useGetContractStagesQuery,
  useGetMilestonesQuery,
} from "@/services/deliveryApi";
import {
  useCreateContractVariationMutation,
  useGetContractVariationsQuery,
  useUpdateContractVariationMutation,
  type ContractVariationDetail,
  type CreateContractVariationRequest,
} from "@/services/variationsApi";
import { DOCUMENT_CATEGORY_LABELS } from "../document-files";
import {
  EvidenceUpload,
  isEligibleEvidence,
} from "./milestone-submission-form";
import { FormSheet, type ProjectContext } from "./project-ui";
import { VARIATION_CATEGORY, categoryFields } from "./variation-rules";

interface Values {
  title: string;
  description: string;
  justification: string;
  category: EContractVariationCategory;
  amountDirection: "increase" | "decrease";
  amount: string;
  daysDirection: "extension" | "reduction";
  days: string;
  scopeImpact: string;
  scheduleImpact: string;
  stageIds: string[];
  milestoneIds: string[];
  /** Document id → caption. */
  evidence: Record<string, string>;
  supersedesVariationId: string;
}

function initialValues(
  variation: ContractVariationDetail | null,
  currencyCode: string,
): Values {
  if (!variation) {
    return {
      title: "",
      description: "",
      justification: "",
      category: EContractVariationCategory.COMBINED,
      amountDirection: "increase",
      amount: "",
      daysDirection: "extension",
      days: "",
      scopeImpact: "",
      scheduleImpact: "",
      stageIds: [],
      milestoneIds: [],
      evidence: {},
      supersedesVariationId: "",
    };
  }
  const amount = BigInt(variation.amountDeltaMinor);
  const magnitude = amount < BigInt(0) ? -amount : amount;
  return {
    title: variation.title,
    description: variation.description,
    justification: variation.justification,
    category: variation.category,
    amountDirection: amount < BigInt(0) ? "decrease" : "increase",
    amount:
      magnitude === BigInt(0)
        ? ""
        : (minorToDecimalInput(magnitude.toString(), currencyCode) ?? ""),
    daysDirection: variation.timeAdjustmentDays < 0 ? "reduction" : "extension",
    days:
      variation.timeAdjustmentDays === 0
        ? ""
        : String(Math.abs(variation.timeAdjustmentDays)),
    scopeImpact: variation.scopeImpact ?? "",
    scheduleImpact: variation.scheduleImpact ?? "",
    stageIds: variation.affectedStageIds,
    milestoneIds: variation.affectedMilestoneIds,
    evidence: Object.fromEntries(
      variation.evidence.map(({ documentId, caption }) => [
        documentId,
        caption ?? "",
      ]),
    ),
    supersedesVariationId: variation.supersedesVariationId ?? "",
  };
}

/**
 * The request for the form's values, or the errors to show. Amounts and days
 * are entered as a direction and a size; the category decides which apply.
 */
export function toVariationRequest(
  values: Values,
  currencyCode: string,
):
  | { request: CreateContractVariationRequest; errors?: undefined }
  | { request?: undefined; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!values.title.trim()) errors.title = "Enter a title.";
  if (!values.description.trim()) errors.description = "Describe the change.";
  if (!values.justification.trim()) {
    errors.justification = "Say why the change is needed.";
  }
  const fields = categoryFields(values.category);
  const combined = values.category === EContractVariationCategory.COMBINED;
  let amountMinor = BigInt(0);
  if (fields.amount) {
    const text = values.amount.trim();
    const parsed = text ? parseDecimalToMinor(text, currencyCode) : null;
    if (text && (parsed === null || BigInt(parsed) === BigInt(0))) {
      errors.amount = "Enter the change in value, in the contract's currency.";
    } else if (parsed !== null) {
      const size = BigInt(parsed);
      amountMinor = values.amountDirection === "decrease" ? -size : size;
    } else if (!combined) {
      errors.amount = "Enter the change in value, in the contract's currency.";
    }
  }
  let days = 0;
  if (fields.days) {
    const text = values.days.trim();
    if (text && (!/^[1-9]\d{0,3}$/.test(text) || Number(text) > 3650)) {
      errors.days = "Enter a whole number of days, from 1 to 3,650.";
    } else if (text) {
      days = Number(text) * (values.daysDirection === "reduction" ? -1 : 1);
    } else if (!combined) {
      errors.days = "Enter the number of days.";
    }
  }
  if (
    combined &&
    amountMinor === BigInt(0) &&
    days === 0 &&
    !errors.amount &&
    !errors.days
  ) {
    errors.amount =
      "A combined variation changes the value, the end date or both.";
  }
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      title: values.title.trim(),
      description: values.description.trim(),
      justification: values.justification.trim(),
      category: values.category,
      amountDeltaMinor: amountMinor.toString(),
      timeAdjustmentDays: days,
      scopeImpact: values.scopeImpact.trim() || null,
      scheduleImpact: values.scheduleImpact.trim() || null,
      affectedStageIds: values.stageIds,
      affectedMilestoneIds: values.milestoneIds,
      evidence: Object.entries(values.evidence).map(
        ([documentId, caption]) => ({
          documentId,
          caption: caption.trim() || null,
        }),
      ),
      supersedesVariationId: values.supersedesVariationId || null,
    },
  };
}

/**
 * Drafting or changing a variation: the Contractor Project Lead. Saved as a
 * draft; it is submitted from its page. A variation the client asked about
 * can change too, before it is answered.
 */
export function VariationSheet({
  project,
  open,
  variation,
  onClose,
  onSaved,
}: {
  project: ProjectContext;
  open: boolean;
  /** The variation to change; null drafts a new one. */
  variation: ContractVariationDetail | null;
  onClose: () => void;
  onSaved?: (variation: ContractVariationDetail) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <FormSheet open={open} busy={busy} onClose={onClose}>
      <VariationForm
        project={project}
        variation={variation}
        onBusyChange={setBusy}
        onDone={(saved) => {
          if (saved) onSaved?.(saved);
          onClose();
        }}
      />
    </FormSheet>
  );
}

function VariationForm({
  project,
  variation,
  onBusyChange,
  onDone,
}: {
  project: ProjectContext;
  variation: ContractVariationDetail | null;
  onBusyChange: (busy: boolean) => void;
  onDone: (saved: ContractVariationDetail | null) => void;
}) {
  const id = useId();
  const { companyId, contractId, contract } = project;
  const currency = contract.currencyCode;
  const [values, setValues] = useState(() =>
    initialValues(variation, currency),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [create, createState] = useCreateContractVariationMutation();
  const [update, updateState] = useUpdateContractVariationMutation();
  const state = variation ? updateState : createState;
  const stages = useGetContractStagesQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
  });
  const milestones = useGetMilestonesQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
  });
  const approved = useGetContractVariationsQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
    status: EContractVariationStatus.APPROVED,
  });
  const documents = useGetContractDocumentsQuery({
    companyId,
    contractId,
    page: 1,
    limit: 100,
  });
  const eligible = (documents.currentData?.data ?? []).filter((document) =>
    isEligibleEvidence(document, companyId),
  );
  const fields = categoryFields(values.category);

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }
  function toggle(
    key: "stageIds" | "milestoneIds",
    value: string,
    on: boolean,
  ) {
    setValues((current) => ({
      ...current,
      [key]: on
        ? [...current[key], value]
        : current[key].filter((item) => item !== value),
    }));
  }
  function toggleEvidence(documentId: string, on: boolean) {
    setValues((current) => {
      const evidence = { ...current.evidence };
      if (on) evidence[documentId] = evidence[documentId] ?? "";
      else delete evidence[documentId];
      return { ...current, evidence };
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const built = toVariationRequest(values, currency);
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    onBusyChange(true);
    const result = variation
      ? await update({
          companyId,
          contractId,
          variationId: variation.id,
          body: built.request,
        })
      : await create({ companyId, contractId, body: built.request });
    onBusyChange(false);
    if ("data" in result && result.data) {
      notifySuccess(
        variation ? "Variation saved" : "Variation drafted",
        result.data.referenceNumber,
      );
      onDone(result.data);
    }
  }

  const title = variation
    ? `Change ${variation.referenceNumber}`
    : "Draft a variation";
  const stageList = stages.currentData?.data ?? [];
  const milestoneList = milestones.currentData?.data ?? [];
  const approvedList = (approved.currentData?.data ?? []).filter(
    ({ id: other }) => other !== variation?.id,
  );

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
          Saved as a draft that only your company sees. Submit it from its page
          when it is ready for the client. Nothing changes on the contract until
          it is approved.
        </SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 p-4">
        <RequiredFieldsNote />
        {state.error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {getApiErrorMessage(
                state.error,
                "The variation couldn't be saved.",
              )}
            </AlertDescription>
          </Alert>
        ) : null}

        <FormSection legend="The change">
          <FormGrid columns={1}>
            <FormField
              id={`${id}-title`}
              label="Title"
              required
              error={errors.title}
            >
              {(control) => (
                <Input
                  {...control}
                  value={values.title}
                  maxLength={255}
                  onChange={(event) => set("title", event.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-description`}
              label="Description"
              required
              error={errors.description}
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={4}
                  value={values.description}
                  maxLength={10000}
                  onChange={(event) => set("description", event.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-justification`}
              label="Justification"
              required
              description="Why the change is needed."
              error={errors.justification}
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={3}
                  value={values.justification}
                  maxLength={10000}
                  onChange={(event) => set("justification", event.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-category`}
              label="Category"
              required
              description={VARIATION_CATEGORY[values.category].description}
            >
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.category}
                  onChange={(event) =>
                    set(
                      "category",
                      event.target.value as EContractVariationCategory,
                    )
                  }
                >
                  {Object.values(EContractVariationCategory).map((category) => (
                    <NativeSelectOption key={category} value={category}>
                      {VARIATION_CATEGORY[category].label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          </FormGrid>
        </FormSection>

        {fields.amount || fields.days ? (
          <FormSection
            legend="Impact"
            description={`The contract is worth ${formatMoneyMinor(contract.originalValueMinor, currency)} and ends on its original end date; a variation applies only once approved.`}
          >
            <FormGrid columns={2}>
              {fields.amount ? (
                <>
                  <FormField id={`${id}-amount-direction`} label="Value">
                    {(control) => (
                      <NativeSelect
                        {...control}
                        className="w-full"
                        value={values.amountDirection}
                        onChange={(event) =>
                          set(
                            "amountDirection",
                            event.target.value as Values["amountDirection"],
                          )
                        }
                      >
                        <NativeSelectOption value="increase">
                          Increase
                        </NativeSelectOption>
                        <NativeSelectOption value="decrease">
                          Decrease
                        </NativeSelectOption>
                      </NativeSelect>
                    )}
                  </FormField>
                  <FormField
                    id={`${id}-amount`}
                    label={`Amount (${currency})`}
                    required={
                      values.category === EContractVariationCategory.COST
                    }
                    optional={
                      values.category === EContractVariationCategory.COMBINED
                    }
                    error={errors.amount}
                  >
                    {(control) => (
                      <Input
                        {...control}
                        inputMode="decimal"
                        value={values.amount}
                        onChange={(event) => set("amount", event.target.value)}
                      />
                    )}
                  </FormField>
                </>
              ) : null}
              {fields.days ? (
                <>
                  <FormField id={`${id}-days-direction`} label="End date">
                    {(control) => (
                      <NativeSelect
                        {...control}
                        className="w-full"
                        value={values.daysDirection}
                        onChange={(event) =>
                          set(
                            "daysDirection",
                            event.target.value as Values["daysDirection"],
                          )
                        }
                      >
                        <NativeSelectOption value="extension">
                          Extension
                        </NativeSelectOption>
                        <NativeSelectOption value="reduction">
                          Reduction
                        </NativeSelectOption>
                      </NativeSelect>
                    )}
                  </FormField>
                  <FormField
                    id={`${id}-days`}
                    label="Calendar days"
                    required={
                      values.category === EContractVariationCategory.TIME
                    }
                    optional={
                      values.category === EContractVariationCategory.COMBINED
                    }
                    error={errors.days}
                  >
                    {(control) => (
                      <Input
                        {...control}
                        inputMode="numeric"
                        value={values.days}
                        onChange={(event) => set("days", event.target.value)}
                      />
                    )}
                  </FormField>
                </>
              ) : null}
            </FormGrid>
          </FormSection>
        ) : null}

        <FormSection legend="What it affects">
          <FormGrid columns={1}>
            <FormField id={`${id}-scope-impact`} label="Scope changes" optional>
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  value={values.scopeImpact}
                  onChange={(event) => set("scopeImpact", event.target.value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-schedule-impact`}
              label="Schedule changes"
              optional
            >
              {(control) => (
                <Textarea
                  {...control}
                  rows={2}
                  value={values.scheduleImpact}
                  onChange={(event) =>
                    set("scheduleImpact", event.target.value)
                  }
                />
              )}
            </FormField>
          </FormGrid>
          <CheckList
            id={`${id}-stages`}
            legend="Affected stages"
            empty="The contract has no stages yet."
            items={stageList.map((stage) => ({
              id: stage.id,
              label: `${stage.sequence}. ${stage.name}`,
            }))}
            selected={values.stageIds}
            onToggle={(value, on) => toggle("stageIds", value, on)}
          />
          <CheckList
            id={`${id}-milestones`}
            legend="Affected milestones"
            empty="The contract has no milestones yet."
            items={milestoneList.map((milestone) => ({
              id: milestone.id,
              label: milestone.title,
            }))}
            selected={values.milestoneIds}
            onToggle={(value, on) => toggle("milestoneIds", value, on)}
          />
          <p className="text-xs text-muted-foreground">
            Naming them changes nothing on them: approval never completes a
            milestone or changes its progress.
          </p>
        </FormSection>

        <FormSection
          legend="Supporting documents"
          description="Contract documents your company uploaded and shared with all parties. At least one is needed to submit."
        >
          {documents.isLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading your documents…
            </p>
          ) : eligible.length ? (
            <ul className="space-y-2" aria-label="Documents you can attach">
              {eligible.map((document) => {
                const checkbox = `${id}-doc-${document.id}`;
                const on = document.id in values.evidence;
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
                          toggleEvidence(document.id, checked === true)
                        }
                      />
                      <span className="min-w-0">
                        <span className="block font-medium break-words">
                          {document.title}
                        </span>
                        <span className="block text-xs break-words text-muted-foreground">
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
              None of your company&apos;s documents on this contract can be
              attached yet. Upload one below.
            </p>
          )}
          <EvidenceUpload
            project={project}
            onBusyChange={onBusyChange}
            onUploaded={(documentId) => toggleEvidence(documentId, true)}
          />
        </FormSection>

        {approvedList.length ? (
          <FormSection legend="Amends an approved variation">
            <FormField
              id={`${id}-supersedes`}
              label="Approved variation"
              optional
              description="An approved variation can't be changed; a new one that refers to it amends it."
            >
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={values.supersedesVariationId}
                  onChange={(event) =>
                    set("supersedesVariationId", event.target.value)
                  }
                >
                  <NativeSelectOption value="">None</NativeSelectOption>
                  {approvedList.map((other) => (
                    <NativeSelectOption key={other.id} value={other.id}>
                      {other.referenceNumber} · {other.title}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          </FormSection>
        ) : null}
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
          {state.isLoading
            ? "Saving…"
            : variation
              ? "Save changes"
              : "Save draft"}
        </Button>
      </SheetFooter>
    </form>
  );
}

/** A fieldset of checkboxes. */
function CheckList({
  id,
  legend,
  empty,
  items,
  selected,
  onToggle,
}: {
  id: string;
  legend: string;
  empty: string;
  items: Array<{ id: string; label: string }>;
  selected: string[];
  onToggle: (id: string, on: boolean) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      {items.length ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {items.map((item) => {
            const checkbox = `${id}-${item.id}`;
            return (
              <li key={item.id}>
                <label
                  htmlFor={checkbox}
                  className="flex items-start gap-2 text-sm"
                >
                  <Checkbox
                    id={checkbox}
                    checked={selected.includes(item.id)}
                    onCheckedChange={(checked) =>
                      onToggle(item.id, checked === true)
                    }
                  />
                  <span className="break-words">{item.label}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </fieldset>
  );
}
