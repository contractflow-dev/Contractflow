"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { RiAddLine, RiDeleteBinLine } from "@remixicon/react";
import {
  EHseCorrectiveActionPriority,
  EHseIncidentPersonInvolvement,
  EHseIncidentType,
  EHseSeverity,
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
import { DatePicker, DateTimePicker } from "@/components/forms/date-picker";
import {
  FormField,
  FormGrid,
  FormSection,
  RequiredFieldsNote,
} from "@/components/forms/form-field";
import { getApiErrorMessage } from "@/lib/apiError";
import { minorToDecimalInput, parseDecimalToMinor } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import {
  useGetHseAssigneesQuery,
  useRaiseCorrectiveActionMutation,
  useSetIncidentPeopleMutation,
  useUpdateIncidentMutation,
  type HseIncidentDetail,
  type HseIncidentPersonInput,
  type UpdateHseIncidentRequest,
} from "@/services/incidentsApi";
import { FormSheet } from "../project/project-ui";
import {
  INCIDENT_TYPE,
  INVOLVEMENT,
  PRIORITY,
  SEVERITY,
  isoToLocalDateTime,
  localDateTimeToIso,
  type IncidentContext,
} from "./incident-rules";

/** A sheet's form: title, errors, fields and the save and cancel buttons. */
export function SheetForm({
  title,
  description,
  error,
  saving,
  submitLabel,
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  description: string;
  error: unknown;
  saving: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  return (
    <form
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        onSubmit();
      }}
      noValidate
      className="flex min-h-full flex-col"
      aria-label={title}
    >
      <SheetHeader className="border-b">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{description}</SheetDescription>
      </SheetHeader>
      <div className="flex-1 space-y-6 p-4">
        <RequiredFieldsNote />
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>
              {getApiErrorMessage(error, "That couldn't be saved.")}
            </AlertDescription>
          </Alert>
        ) : null}
        {children}
      </div>
      <SheetFooter className="sticky bottom-0 flex-row justify-end gap-2 border-t bg-popover">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : submitLabel}
        </Button>
      </SheetFooter>
    </form>
  );
}

interface InvestigationValues {
  incidentType: EHseIncidentType;
  severity: EHseSeverity;
  locationDetail: string;
  description: string;
  rootCause: string;
  investigationSummary: string;
  lostTimeDays: string;
  estimatedCost: string;
  isNotifiable: boolean;
  authorityNotifiedAt: string;
  authorityName: string;
  authorityReference: string;
}

/** The investigation's request, or the errors to show. */
export function toInvestigationRequest(
  values: InvestigationValues,
  currencyCode: string,
):
  | { request: UpdateHseIncidentRequest; errors?: undefined }
  | { request?: undefined; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!values.locationDetail.trim())
    errors.locationDetail = "Say where on the site.";
  if (!values.description.trim())
    errors.description = "Describe what happened.";
  const days = values.lostTimeDays.trim() || "0";
  if (!/^\d{1,4}$/.test(days) || Number(days) > 3650)
    errors.lostTimeDays = "Enter whole days, from 0.";
  const cost = values.estimatedCost.trim()
    ? parseDecimalToMinor(values.estimatedCost, currencyCode)
    : null;
  if (values.estimatedCost.trim() && cost === null)
    errors.estimatedCost = "Enter an amount in the contract's currency.";
  const notifiedAt = values.authorityNotifiedAt
    ? localDateTimeToIso(values.authorityNotifiedAt)
    : null;
  if (values.isNotifiable) {
    if (Boolean(notifiedAt) !== Boolean(values.authorityName.trim())) {
      const field = notifiedAt ? "authorityName" : "authorityNotifiedAt";
      errors[field] = "Record both when and to which authority.";
    }
  }
  if (Object.keys(errors).length) return { errors };
  return {
    request: {
      incidentType: values.incidentType,
      severity: values.severity,
      locationDetail: values.locationDetail.trim(),
      description: values.description.trim(),
      rootCause: values.rootCause.trim() || null,
      investigationSummary: values.investigationSummary.trim() || null,
      lostTimeDays: Number(days),
      estimatedCostMinor: cost,
      isNotifiable: values.isNotifiable,
      authorityNotifiedAt: values.isNotifiable ? notifiedAt : null,
      authorityName: values.isNotifiable
        ? values.authorityName.trim() || null
        : null,
      authorityReference: values.isNotifiable
        ? values.authorityReference.trim() || null
        : null,
    },
  };
}

/** The contractor's HSE role records the investigation. */
export function InvestigationSheet({
  context,
  incident,
  open,
  onClose,
}: {
  context: IncidentContext;
  incident: HseIncidentDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose}>
      <InvestigationForm
        context={context}
        incident={incident}
        onDone={onClose}
      />
    </FormSheet>
  );
}

function InvestigationForm({
  context,
  incident,
  onDone,
}: {
  context: IncidentContext;
  incident: HseIncidentDetail;
  onDone: () => void;
}) {
  const id = useId();
  const [update, state] = useUpdateIncidentMutation();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [values, setValues] = useState<InvestigationValues>(() => ({
    incidentType: incident.incidentType,
    severity: incident.severity,
    locationDetail: incident.locationDetail,
    description: incident.description,
    rootCause: incident.rootCause ?? "",
    investigationSummary: incident.investigationSummary ?? "",
    lostTimeDays: String(incident.lostTimeDays),
    estimatedCost: incident.estimatedCostMinor
      ? (minorToDecimalInput(
          incident.estimatedCostMinor,
          incident.currencyCode,
        ) ?? "")
      : "",
    isNotifiable: incident.isNotifiable,
    authorityNotifiedAt: isoToLocalDateTime(incident.authorityNotifiedAt),
    authorityName: incident.authorityName ?? "",
    authorityReference: incident.authorityReference ?? "",
  }));
  const set = <K extends keyof InvestigationValues>(
    key: K,
    value: InvestigationValues[K],
  ) => setValues((current) => ({ ...current, [key]: value }));

  async function submit() {
    const built = toInvestigationRequest(values, incident.currencyCode);
    if (built.errors) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    const result = await update({
      companyId: context.companyId,
      contractId: context.contractId,
      incidentId: incident.id,
      body: built.request,
    });
    if ("data" in result) {
      notifySuccess("Investigation saved", incident.referenceNumber);
      onDone();
    }
  }

  const text = (
    key: "rootCause" | "investigationSummary" | "description",
    label: string,
    required = false,
  ) => (
    <FormField
      id={`${id}-${key}`}
      label={label}
      required={required}
      optional={!required}
      error={errors[key]}
    >
      {(control) => (
        <Textarea
          {...control}
          rows={4}
          maxLength={10_000}
          value={values[key]}
          onChange={(event) => set(key, event.target.value)}
        />
      )}
    </FormField>
  );

  return (
    <SheetForm
      title={`Investigation of ${incident.referenceNumber}`}
      description="The root cause and the summary are needed before the incident is submitted for closure."
      error={state.error}
      saving={state.isLoading}
      submitLabel="Save investigation"
      onSubmit={() => void submit()}
      onCancel={onDone}
    >
      <FormSection legend="The incident">
        <FormGrid columns={2}>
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
              onChange={(event) => set("locationDetail", event.target.value)}
            />
          )}
        </FormField>
        {text("description", "What happened", true)}
      </FormSection>
      <FormSection legend="Findings">
        {text("rootCause", "Root cause")}
        {text("investigationSummary", "Investigation summary")}
        <FormGrid columns={2}>
          <FormField
            id={`${id}-lost`}
            label="Lost time (days)"
            error={errors.lostTimeDays}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="numeric"
                value={values.lostTimeDays}
                onChange={(event) => set("lostTimeDays", event.target.value)}
              />
            )}
          </FormField>
          <FormField
            id={`${id}-cost`}
            label={`Estimated cost (${incident.currencyCode})`}
            optional
            error={errors.estimatedCost}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                value={values.estimatedCost}
                onChange={(event) => set("estimatedCost", event.target.value)}
              />
            )}
          </FormField>
        </FormGrid>
      </FormSection>
      <FormSection legend="Authority">
        <label
          htmlFor={`${id}-notifiable`}
          className="flex items-start gap-3 text-sm"
        >
          <Checkbox
            id={`${id}-notifiable`}
            checked={values.isNotifiable}
            onCheckedChange={(checked) => set("isNotifiable", checked === true)}
          />
          <span>It must be reported to an authority</span>
        </label>
        {values.isNotifiable ? (
          <FormGrid columns={2}>
            <FormField
              id={`${id}-notified`}
              label="Reported on"
              error={errors.authorityNotifiedAt}
            >
              {(control) => (
                <DateTimePicker
                  {...control}
                  timeLabel="Time reported"
                  value={values.authorityNotifiedAt}
                  onValueChange={(value) => set("authorityNotifiedAt", value)}
                />
              )}
            </FormField>
            <FormField
              id={`${id}-authority`}
              label="Authority"
              error={errors.authorityName}
            >
              {(control) => (
                <Input
                  {...control}
                  maxLength={255}
                  value={values.authorityName}
                  onChange={(event) => set("authorityName", event.target.value)}
                />
              )}
            </FormField>
            <FormField id={`${id}-reference`} label="Their reference" optional>
              {(control) => (
                <Input
                  {...control}
                  maxLength={100}
                  value={values.authorityReference}
                  onChange={(event) =>
                    set("authorityReference", event.target.value)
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

const emptyPerson = (): HseIncidentPersonInput => ({
  firstName: "",
  lastName: "",
  involvement: EHseIncidentPersonInvolvement.INJURED_PERSON,
  employerName: "",
  jobTitle: "",
  injuryDescription: "",
  bodyPartAffected: "",
  treatmentGiven: "",
  statement: "",
});

/** The people involved: personal and medical details, HSE roles only. */
export function PeopleSheet({
  context,
  incident,
  open,
  onClose,
}: {
  context: IncidentContext;
  incident: HseIncidentDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose}>
      <PeopleForm context={context} incident={incident} onDone={onClose} />
    </FormSheet>
  );
}

function PeopleForm({
  context,
  incident,
  onDone,
}: {
  context: IncidentContext;
  incident: HseIncidentDetail;
  onDone: () => void;
}) {
  const id = useId();
  const [save, state] = useSetIncidentPeopleMutation();
  const [people, setPeople] = useState<HseIncidentPersonInput[]>(() =>
    (incident.people ?? []).map((person) => ({
      firstName: person.firstName,
      lastName: person.lastName,
      involvement: person.involvement,
      employerName: person.employerName ?? "",
      jobTitle: person.jobTitle ?? "",
      injuryDescription: person.injuryDescription ?? "",
      bodyPartAffected: person.bodyPartAffected ?? "",
      treatmentGiven: person.treatmentGiven ?? "",
      statement: person.statement ?? "",
    })),
  );
  const [missing, setMissing] = useState(false);
  const update = (index: number, change: Partial<HseIncidentPersonInput>) =>
    setPeople((current) =>
      current.map((person, i) =>
        i === index ? { ...person, ...change } : person,
      ),
    );

  async function submit() {
    if (
      people.some(
        ({ firstName, lastName }) => !firstName.trim() || !lastName.trim(),
      )
    ) {
      setMissing(true);
      return;
    }
    setMissing(false);
    const result = await save({
      companyId: context.companyId,
      contractId: context.contractId,
      incidentId: incident.id,
      people,
    });
    if ("data" in result) {
      notifySuccess("People saved", incident.referenceNumber);
      onDone();
    }
  }

  const field = (
    index: number,
    key: keyof HseIncidentPersonInput,
    label: string,
    long = false,
  ) => (
    <FormField id={`${id}-${index}-${key}`} label={label} optional>
      {(control) =>
        long ? (
          <Textarea
            {...control}
            rows={2}
            value={(people[index][key] as string) ?? ""}
            onChange={(event) => update(index, { [key]: event.target.value })}
          />
        ) : (
          <Input
            {...control}
            value={(people[index][key] as string) ?? ""}
            onChange={(event) => update(index, { [key]: event.target.value })}
          />
        )
      }
    </FormField>
  );

  return (
    <SheetForm
      title={`People involved in ${incident.referenceNumber}`}
      description="Shown to HSE roles only, never to site staff or in the activity log."
      error={state.error}
      saving={state.isLoading}
      submitLabel="Save people"
      onSubmit={() => void submit()}
      onCancel={onDone}
    >
      {missing ? (
        <Alert variant="destructive">
          <AlertDescription>
            Every person needs a first and last name.
          </AlertDescription>
        </Alert>
      ) : null}
      {people.map((person, index) => (
        <FormSection
          key={index}
          legend={`Person ${index + 1}`}
          description={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                setPeople((current) => current.filter((_, i) => i !== index))
              }
            >
              <RiDeleteBinLine aria-hidden="true" data-icon="inline-start" />
              Remove person {index + 1}
            </Button>
          }
        >
          <FormGrid columns={2}>
            <FormField id={`${id}-${index}-first`} label="First name" required>
              {(control) => (
                <Input
                  {...control}
                  maxLength={100}
                  value={person.firstName}
                  onChange={(event) =>
                    update(index, { firstName: event.target.value })
                  }
                />
              )}
            </FormField>
            <FormField id={`${id}-${index}-last`} label="Last name" required>
              {(control) => (
                <Input
                  {...control}
                  maxLength={100}
                  value={person.lastName}
                  onChange={(event) =>
                    update(index, { lastName: event.target.value })
                  }
                />
              )}
            </FormField>
            <FormField
              id={`${id}-${index}-involvement`}
              label="Involvement"
              required
            >
              {(control) => (
                <NativeSelect
                  {...control}
                  className="w-full"
                  value={person.involvement}
                  onChange={(event) =>
                    update(index, {
                      involvement: event.target
                        .value as EHseIncidentPersonInvolvement,
                    })
                  }
                >
                  {Object.values(EHseIncidentPersonInvolvement).map((value) => (
                    <NativeSelectOption key={value} value={value}>
                      {INVOLVEMENT[value]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            {field(index, "employerName", "Employer")}
            {field(index, "jobTitle", "Job title")}
            {field(index, "bodyPartAffected", "Body part affected")}
          </FormGrid>
          {field(index, "injuryDescription", "Injury", true)}
          {field(index, "treatmentGiven", "Treatment given", true)}
          {field(index, "statement", "Statement", true)}
        </FormSection>
      ))}
      <Button
        type="button"
        variant="outline"
        onClick={() => setPeople((current) => [...current, emptyPerson()])}
      >
        <RiAddLine aria-hidden="true" data-icon="inline-start" />
        Add a person
      </Button>
    </SheetForm>
  );
}

/** The contractor's HSE role raises a corrective action. */
export function RaiseActionSheet({
  context,
  incident,
  open,
  onClose,
}: {
  context: IncidentContext;
  incident: HseIncidentDetail;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <FormSheet open={open} onClose={onClose}>
      <RaiseActionForm context={context} incident={incident} onDone={onClose} />
    </FormSheet>
  );
}

function RaiseActionForm({
  context,
  incident,
  onDone,
}: {
  context: IncidentContext;
  incident: HseIncidentDetail;
  onDone: () => void;
}) {
  const id = useId();
  const { companyId, contractId } = context;
  const assignees = useGetHseAssigneesQuery({ companyId, contractId });
  const [raise, state] = useRaiseCorrectiveActionMutation();
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState(EHseCorrectiveActionPriority.MEDIUM);
  const [dueDate, setDueDate] = useState("");
  const [assignee, setAssignee] = useState(context.viewerMembershipId ?? "");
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
      incidentId: incident.id,
      body: {
        description: description.trim(),
        priority,
        dueDate,
        assignedToCompanyUserId: assignee,
      },
    });
    if ("data" in result) {
      notifySuccess("Corrective action raised", incident.referenceNumber);
      onDone();
    }
  }

  return (
    <SheetForm
      title={`Raise an action on ${incident.referenceNumber}`}
      description="Give it to a member of your company with a role on this contract."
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
