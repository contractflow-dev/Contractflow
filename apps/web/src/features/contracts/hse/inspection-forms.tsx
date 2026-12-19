"use client";

import { useId, useState } from "react";
import {
  EHseCorrectiveActionPriority,
  EHseInspectionResult,
  EHseInspectionRiskLevel,
  EHseInspectionType,
  EHseOverallResult,
} from "@contractflow/contracts-schema";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Input } from "@workspace/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select";
import { Textarea } from "@workspace/ui/components/textarea";
import { DatePicker, DateTimePicker } from "@/components/forms/date-picker";
import {
  FormField,
  FormGrid,
  FormSection,
} from "@/components/forms/form-field";
import { notifySuccess } from "@/lib/notify";
import {
  useGetHseAssigneesQuery,
  useGetHseSitesQuery,
} from "@/services/incidentsApi";
import {
  useCompleteInspectionMutation,
  useRaiseFindingActionMutation,
  useSaveFindingMutation,
  useScheduleInspectionMutation,
  useUpdateInspectionMutation,
  type HseInspectionDetail,
  type HseInspectionFinding,
} from "@/services/inspectionsApi";
import { FormSheet } from "../project/project-ui";
import { SheetForm } from "./incident-forms";
import {
  PRIORITY,
  isoToLocalDateTime,
  type IncidentContext,
} from "./incident-rules";
import {
  FINDING_RESULT,
  INSPECTION_TYPE,
  OVERALL_RESULT,
  RISK_LEVEL,
  toCompletionRequest,
  toFindingRequest,
  toScheduleRequest,
  type CompletionValues,
  type FindingValues,
  type ScheduleValues,
} from "./inspection-rules";

/** Schedules an inspection, or edits a scheduled or running one. */
export function ScheduleInspectionSheet({
  context,
  inspection,
  open,
  onClose,
  onSaved,
}: {
  context: IncidentContext;
  /** Given when editing. */
  inspection?: HseInspectionDetail;
  open: boolean;
  onClose: () => void;
  onSaved?: (saved: HseInspectionDetail) => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose}>
      <ScheduleForm
        context={context}
        inspection={inspection}
        onDone={(saved) => {
          if (saved) onSaved?.(saved);
          onClose();
        }}
      />
    </FormSheet>
  );
}

function ScheduleForm({
  context,
  inspection,
  onDone,
}: {
  context: IncidentContext;
  inspection?: HseInspectionDetail;
  onDone: (saved: HseInspectionDetail | null) => void;
}) {
  const id = useId();
  const { companyId, contractId } = context;
  const sites = useGetHseSitesQuery({ companyId, contractId });
  const [schedule, scheduling] = useScheduleInspectionMutation();
  const [update, updating] = useUpdateInspectionMutation();
  const started = Boolean(inspection?.startedAt);
  const [values, setValues] = useState<ScheduleValues>(() => ({
    contractSiteId: inspection?.contractSiteId ?? "",
    inspectionType: inspection?.inspectionType ?? EHseInspectionType.SAFETY,
    scheduledDate: inspection?.scheduledDate ?? "",
    external: Boolean(inspection?.externalInspectorFirstName),
    externalInspectorFirstName: inspection?.externalInspectorFirstName ?? "",
    externalInspectorLastName: inspection?.externalInspectorLastName ?? "",
    externalInspectorOrganization:
      inspection?.externalInspectorOrganization ?? "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const siteList = sites.currentData ?? [];
  const siteId =
    values.contractSiteId || (siteList.length === 1 ? siteList[0].id : "");

  function set<K extends keyof ScheduleValues>(
    key: K,
    value: ScheduleValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit() {
    const built = toScheduleRequest({ ...values, contractSiteId: siteId });
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    // Once started, the scheduled date stays as it was.
    const result = inspection
      ? await update({
          companyId,
          contractId,
          inspectionId: inspection.id,
          body: started
            ? { ...built.request, scheduledDate: undefined }
            : built.request,
        })
      : await schedule({ companyId, contractId, body: built.request });
    if ("data" in result && result.data) {
      notifySuccess(
        inspection ? "Inspection updated" : "Inspection scheduled",
        result.data.referenceNumber,
      );
      onDone(result.data);
    }
  }

  return (
    <SheetForm
      title={
        inspection
          ? `Edit ${inspection.referenceNumber}`
          : "Schedule an inspection"
      }
      description="You are the accountable inspector. Name an outside inspector, such as a regulator, if they carry it out."
      error={(inspection ? updating : scheduling).error}
      saving={scheduling.isLoading || updating.isLoading}
      submitLabel={inspection ? "Save" : "Schedule inspection"}
      onSubmit={() => void submit()}
      onCancel={() => onDone(null)}
    >
      <FormSection legend="The inspection">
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
                onChange={(event) => set("contractSiteId", event.target.value)}
              >
                <NativeSelectOption value="">Choose a site</NativeSelectOption>
                {siteList.map((site) => (
                  <NativeSelectOption key={site.id} value={site.id}>
                    {site.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id={`${id}-type`} label="Type" required>
            {(control) => (
              <NativeSelect
                {...control}
                className="w-full"
                value={values.inspectionType}
                onChange={(event) =>
                  set(
                    "inspectionType",
                    event.target.value as EHseInspectionType,
                  )
                }
              >
                {Object.values(EHseInspectionType).map((type) => (
                  <NativeSelectOption key={type} value={type}>
                    {INSPECTION_TYPE[type]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField
            id={`${id}-date`}
            label="Scheduled for"
            required
            error={errors.scheduledDate}
            description={
              started ? "It has started; the date stays." : undefined
            }
          >
            {(control) => (
              <DatePicker
                {...control}
                disabled={started}
                value={values.scheduledDate}
                onValueChange={(value) => set("scheduledDate", value)}
              />
            )}
          </FormField>
        </FormGrid>
      </FormSection>
      <FormSection legend="Outside inspector">
        <label
          htmlFor={`${id}-external`}
          className="flex items-start gap-3 text-sm"
        >
          <Checkbox
            id={`${id}-external`}
            checked={values.external}
            onCheckedChange={(checked) => set("external", checked === true)}
          />
          <span>
            Someone outside the platform carries it out
            <span className="block text-xs text-muted-foreground">
              Such as a regulator or an auditor. You stay accountable for the
              record.
            </span>
          </span>
        </label>
        {values.external ? (
          <FormGrid columns={2}>
            <FormField
              id={`${id}-first`}
              label="First name"
              required
              error={errors.externalInspectorFirstName}
            >
              {(control) => (
                <Input
                  {...control}
                  maxLength={100}
                  value={values.externalInspectorFirstName}
                  onChange={(event) =>
                    set("externalInspectorFirstName", event.target.value)
                  }
                />
              )}
            </FormField>
            <FormField
              id={`${id}-last`}
              label="Last name"
              required
              error={errors.externalInspectorLastName}
            >
              {(control) => (
                <Input
                  {...control}
                  maxLength={100}
                  value={values.externalInspectorLastName}
                  onChange={(event) =>
                    set("externalInspectorLastName", event.target.value)
                  }
                />
              )}
            </FormField>
            <FormField id={`${id}-org`} label="Organisation" optional>
              {(control) => (
                <Input
                  {...control}
                  maxLength={255}
                  value={values.externalInspectorOrganization}
                  onChange={(event) =>
                    set("externalInspectorOrganization", event.target.value)
                  }
                />
              )}
            </FormField>
          </FormGrid>
        ) : null}
      </FormSection>
    </SheetForm>
  );
}

/** Records a finding, or edits one. */
export function FindingSheet({
  context,
  inspection,
  finding,
  open,
  onClose,
}: {
  context: IncidentContext;
  inspection: HseInspectionDetail;
  finding?: HseInspectionFinding;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose}>
      <FindingForm
        key={finding?.id ?? "new"}
        context={context}
        inspection={inspection}
        finding={finding}
        onDone={onClose}
      />
    </FormSheet>
  );
}

function FindingForm({
  context,
  inspection,
  finding,
  onDone,
}: {
  context: IncidentContext;
  inspection: HseInspectionDetail;
  finding?: HseInspectionFinding;
  onDone: () => void;
}) {
  const id = useId();
  const [save, state] = useSaveFindingMutation();
  const [values, setValues] = useState<FindingValues>(() => ({
    category: finding?.category ?? "",
    description: finding?.description ?? "",
    result: finding?.result ?? EHseInspectionResult.COMPLIANT,
    riskLevel: finding?.riskLevel ?? EHseInspectionRiskLevel.LOW,
    recommendation: finding?.recommendation ?? "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});

  function set<K extends keyof FindingValues>(key: K, value: FindingValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit() {
    const built = toFindingRequest(values);
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    const result = await save({
      companyId: context.companyId,
      contractId: context.contractId,
      inspectionId: inspection.id,
      findingId: finding?.id,
      body: built.request,
    });
    if ("data" in result) {
      notifySuccess(
        finding ? "Finding updated" : "Finding recorded",
        inspection.referenceNumber,
      );
      onDone();
    }
  }

  return (
    <SheetForm
      title={
        finding
          ? `Item ${finding.itemNumber} of ${inspection.referenceNumber}`
          : `Record a finding on ${inspection.referenceNumber}`
      }
      description="One checked item: what was looked at, what was found and how serious it is."
      error={state.error}
      saving={state.isLoading}
      submitLabel={finding ? "Save" : "Record finding"}
      onSubmit={() => void submit()}
      onCancel={onDone}
    >
      <FormSection legend="The finding">
        <FormField
          id={`${id}-category`}
          label="What was checked"
          required
          error={errors.category}
          description="Such as scaffolding, PPE or fire exits."
        >
          {(control) => (
            <Input
              {...control}
              maxLength={100}
              value={values.category}
              onChange={(event) => set("category", event.target.value)}
            />
          )}
        </FormField>
        <FormField
          id={`${id}-description`}
          label="What was found"
          required
          error={errors.description}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              maxLength={10_000}
              value={values.description}
              onChange={(event) => set("description", event.target.value)}
            />
          )}
        </FormField>
        <FormGrid columns={2}>
          <FormField id={`${id}-result`} label="Result" required>
            {(control) => (
              <NativeSelect
                {...control}
                className="w-full"
                value={values.result}
                onChange={(event) =>
                  set("result", event.target.value as EHseInspectionResult)
                }
              >
                {Object.values(EHseInspectionResult).map((value) => (
                  <NativeSelectOption key={value} value={value}>
                    {FINDING_RESULT[value].label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id={`${id}-risk`} label="Risk" required>
            {(control) => (
              <NativeSelect
                {...control}
                className="w-full"
                value={values.riskLevel}
                onChange={(event) =>
                  set(
                    "riskLevel",
                    event.target.value as EHseInspectionRiskLevel,
                  )
                }
              >
                {Object.values(EHseInspectionRiskLevel).map((value) => (
                  <NativeSelectOption key={value} value={value}>
                    {RISK_LEVEL[value]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </FormField>
        </FormGrid>
        <FormField id={`${id}-recommendation`} label="Recommendation" optional>
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              maxLength={10_000}
              value={values.recommendation}
              onChange={(event) => set("recommendation", event.target.value)}
            />
          )}
        </FormField>
      </FormSection>
    </SheetForm>
  );
}

/** Raises a corrective action for the contractor on a non-compliant finding. */
export function RaiseFindingActionSheet({
  context,
  inspection,
  finding,
  open,
  onClose,
}: {
  context: IncidentContext;
  inspection: HseInspectionDetail;
  finding: HseInspectionFinding | null;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose}>
      {finding ? (
        <RaiseFindingActionForm
          key={finding.id}
          context={context}
          inspection={inspection}
          finding={finding}
          onDone={onClose}
        />
      ) : null}
    </FormSheet>
  );
}

function RaiseFindingActionForm({
  context,
  inspection,
  finding,
  onDone,
}: {
  context: IncidentContext;
  inspection: HseInspectionDetail;
  finding: HseInspectionFinding;
  onDone: () => void;
}) {
  const id = useId();
  const { companyId, contractId } = context;
  const assignees = useGetHseAssigneesQuery({ companyId, contractId });
  const [raise, state] = useRaiseFindingActionMutation();
  const [description, setDescription] = useState(finding.recommendation ?? "");
  const [priority, setPriority] = useState(
    finding.riskLevel === EHseInspectionRiskLevel.HIGH
      ? EHseCorrectiveActionPriority.HIGH
      : EHseCorrectiveActionPriority.MEDIUM,
  );
  const [dueDate, setDueDate] = useState("");
  const [assignee, setAssignee] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit() {
    const next: Record<string, string> = {};
    if (!description.trim()) next.description = "Say what must be done.";
    if (!dueDate) next.dueDate = "Choose a due date.";
    if (!assignee) next.assignee = "Choose who does it.";
    setErrors(next);
    if (Object.keys(next).length) return;
    const result = await raise({
      companyId,
      contractId,
      inspectionId: inspection.id,
      findingId: finding.id,
      body: {
        description: description.trim(),
        priority,
        dueDate,
        assignedToCompanyUserId: assignee,
      },
    });
    if ("data" in result) {
      notifySuccess("Corrective action raised", inspection.referenceNumber);
      onDone();
    }
  }

  return (
    <SheetForm
      title={`Raise an action on item ${finding.itemNumber}`}
      description="The contractor's team does the work; the client's HSE Manager verifies it."
      error={state.error}
      saving={state.isLoading}
      submitLabel="Raise action"
      onSubmit={() => void submit()}
      onCancel={onDone}
    >
      <FormSection legend="The action">
        <FormField
          id={`${id}-description`}
          label="What must be done"
          required
          error={errors.description}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={3}
              maxLength={5000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </FormField>
        <FormGrid columns={2}>
          <FormField id={`${id}-priority`} label="Priority" required>
            {(control) => (
              <NativeSelect
                {...control}
                className="w-full"
                value={priority}
                onChange={(event) =>
                  setPriority(
                    event.target.value as EHseCorrectiveActionPriority,
                  )
                }
              >
                {Object.values(EHseCorrectiveActionPriority).map((value) => (
                  <NativeSelectOption key={value} value={value}>
                    {PRIORITY[value]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField
            id={`${id}-due`}
            label="Due"
            required
            error={errors.dueDate}
          >
            {(control) => (
              <DatePicker
                {...control}
                value={dueDate}
                onValueChange={(value) => setDueDate(value)}
              />
            )}
          </FormField>
        </FormGrid>
        <FormField
          id={`${id}-assignee`}
          label="Who does it"
          required
          error={errors.assignee}
        >
          {(control) => (
            <NativeSelect
              {...control}
              className="w-full"
              value={assignee}
              onChange={(event) => setAssignee(event.target.value)}
            >
              <NativeSelectOption value="">Choose a member</NativeSelectOption>
              {(assignees.currentData ?? []).map((member) => (
                <NativeSelectOption
                  key={member.companyUserId}
                  value={member.companyUserId}
                >
                  {member.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </FormField>
      </FormSection>
    </SheetForm>
  );
}

/** Completes the inspection with its overall result. */
export function CompleteInspectionSheet({
  context,
  inspection,
  open,
  onClose,
}: {
  context: IncidentContext;
  inspection: HseInspectionDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose}>
      <CompleteForm
        context={context}
        inspection={inspection}
        onDone={onClose}
      />
    </FormSheet>
  );
}

function CompleteForm({
  context,
  inspection,
  onDone,
}: {
  context: IncidentContext;
  inspection: HseInspectionDetail;
  onDone: () => void;
}) {
  const id = useId();
  const [complete, state] = useCompleteInspectionMutation();
  const [values, setValues] = useState<CompletionValues>(() => ({
    conductedAt: isoToLocalDateTime(new Date().toISOString()),
    overallResult: inspection.nonCompliantCount
      ? EHseOverallResult.FAIL
      : EHseOverallResult.PASS,
    score: "",
    summary: "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});

  function set<K extends keyof CompletionValues>(
    key: K,
    value: CompletionValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function submit() {
    const built = toCompletionRequest(values);
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    const result = await complete({
      companyId: context.companyId,
      contractId: context.contractId,
      inspectionId: inspection.id,
      body: built.request,
    });
    if ("data" in result) {
      notifySuccess("Inspection completed", inspection.referenceNumber);
      onDone();
    }
  }

  return (
    <SheetForm
      title={`Complete ${inspection.referenceNumber}`}
      description="A completed inspection and its findings can't change, and the other side can read it."
      error={state.error}
      saving={state.isLoading}
      submitLabel="Complete inspection"
      onSubmit={() => void submit()}
      onCancel={onDone}
    >
      <FormSection legend="The result">
        <FormGrid columns={2}>
          <FormField
            id={`${id}-conducted`}
            label="When it took place"
            required
            error={errors.conductedAt}
          >
            {(control) => (
              <DateTimePicker
                {...control}
                timeLabel="Time it took place"
                value={values.conductedAt}
                onValueChange={(value) => set("conductedAt", value)}
              />
            )}
          </FormField>
          <FormField id={`${id}-result`} label="Overall result" required>
            {(control) => (
              <NativeSelect
                {...control}
                className="w-full"
                value={values.overallResult}
                onChange={(event) =>
                  set("overallResult", event.target.value as EHseOverallResult)
                }
              >
                {Object.values(EHseOverallResult).map((value) => (
                  <NativeSelectOption key={value} value={value}>
                    {OVERALL_RESULT[value].label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField
            id={`${id}-score`}
            label="Score (%)"
            optional
            error={errors.score}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                value={values.score}
                onChange={(event) => set("score", event.target.value)}
              />
            )}
          </FormField>
        </FormGrid>
        <FormField
          id={`${id}-summary`}
          label="Summary"
          required
          error={errors.summary}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={4}
              maxLength={10_000}
              value={values.summary}
              onChange={(event) => set("summary", event.target.value)}
            />
          )}
        </FormField>
      </FormSection>
    </SheetForm>
  );
}
