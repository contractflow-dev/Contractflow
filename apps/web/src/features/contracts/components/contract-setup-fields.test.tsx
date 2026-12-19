import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormProvider, useForm, type FieldErrors } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { ECurrencyCode } from "@contractflow/contracts-schema";
import {
  createContractDefaults,
  type CreateContractFormValues,
} from "../create-contract-schema";
import {
  ContractBasicsFields,
  ContractCommercialFields,
  ContractDatesFields,
  ContractPartiesFields,
} from "./contract-setup-fields";

function Harness({
  values,
  errors,
  children,
}: {
  values?: CreateContractFormValues;
  errors?: FieldErrors<CreateContractFormValues>;
  children: ReactNode;
}) {
  const form = useForm<CreateContractFormValues>({
    defaultValues: values ?? createContractDefaults("Africa/Lagos"),
    errors,
  });
  return (
    <FormProvider {...form}>
      <form>{children}</form>
    </FormProvider>
  );
}

function renderAllSteps(
  props: {
    values?: CreateContractFormValues;
    errors?: FieldErrors<CreateContractFormValues>;
  } = {},
) {
  return renderToStaticMarkup(
    <Harness values={props.values} errors={props.errors}>
      <ContractBasicsFields />
      <ContractPartiesFields />
      <ContractCommercialFields />
      <ContractDatesFields />
    </Harness>,
  );
}

/** The opening tag of the control with this id. */
function controlTag(markup: string, id: string): string {
  const tag = markup.match(
    new RegExp(`<(?:input|select|textarea|button)[^>]*id="${id}"[^>]*>`),
  )?.[0];
  if (!tag) throw new Error(`No control with id ${id}`);
  return tag;
}

describe("contract setup step fields", () => {
  it("groups each step's fields into labelled fieldsets", () => {
    const markup = renderAllSteps();
    const legends = [...markup.matchAll(/<legend[^>]*>([^<]+)<\/legend>/g)].map(
      (match) => match[1],
    );
    expect(legends).toEqual([
      "Contract basics",
      "Workspaces",
      "Commercial terms",
      "Contract dates and duration",
    ]);
  });

  it("gives every control a label", () => {
    const markup = renderAllSteps();
    // Visible fields, not the hidden inputs behind the shared checkboxes.
    const ids = [
      ...markup.matchAll(
        /<(?:input|select|textarea|button(?=[^>]*data-slot="popover-trigger"))(?![^>]*aria-hidden)[^>]*id="([^"]+)"/g,
      ),
    ].map((match) => match[1]);
    expect(ids.length).toBe(16);
    for (const id of ids) expect(markup).toContain(`for="${id}"`);
    expect(markup.match(/role="checkbox"/g)).toHaveLength(3);
  });

  it("marks exactly the fields the API requires", () => {
    const markup = renderAllSteps();
    const required = [
      "referenceNumber",
      "title",
      "contractType",
      "originalValue",
      "currencyCode",
      "paymentTermsDays",
      "retentionRate",
      "awardDate",
      "startDate",
      "endDate",
      "defectsLiabilityDays",
      "timezone",
    ];
    const optional = [
      "description",
      "advancePaymentRate",
      "liquidatedDamagesPerDay",
      "revisedEndDate",
    ];
    // Removed: when a contract completed is its status history.
    expect(markup).not.toContain("new-contract-actualCompletionDate");
    expect(markup).not.toContain("Actual completion date");
    // A date's control is a button, which can't carry aria-required: its
    // label says "required" instead.
    const dates = ["awardDate", "startDate", "endDate"];
    for (const name of dates) {
      const label = markup.match(
        new RegExp(`<label[^>]*for="new-contract-${name}"[^>]*>.*?</label>`),
      )?.[0];
      expect(label).toContain("required");
    }
    for (const name of required.filter((name) => !dates.includes(name))) {
      expect(controlTag(markup, `new-contract-${name}`)).toContain(
        'aria-required="true"',
      );
    }
    for (const name of optional) {
      expect(controlTag(markup, `new-contract-${name}`)).not.toContain(
        "aria-required",
      );
    }
  });

  it("leaves retention, the revised end date and defects liability off the New contract form", () => {
    const markup = renderToStaticMarkup(
      <Harness>
        <ContractCommercialFields creating />
        <ContractDatesFields creating />
      </Harness>,
    );
    for (const name of [
      "retentionRate",
      "revisedEndDate",
      "defectsLiabilityDays",
    ]) {
      expect(markup).not.toContain(`new-contract-${name}`);
    }
    expect(markup).not.toContain("Retention rate");
    expect(markup).not.toContain("Revised end date");
    expect(markup).not.toContain("Defects liability");
    // The rest of both steps is still asked for.
    for (const name of ["originalValue", "paymentTermsDays", "endDate"]) {
      expect(markup).toContain(`id="new-contract-${name}"`);
    }
  });

  it("asks for amounts and percentages, not minor units or basis points", () => {
    const markup = renderAllSteps();

    expect(markup).not.toMatch(/minor units|smallest unit/i);
    expect(markup).not.toMatch(/\(basis points\)/);
    expect(markup).toContain(">Retention rate (%)");
    expect(markup).toContain(">Advance payment rate (%)");
    expect(controlTag(markup, "new-contract-originalValue")).toContain(
      'inputMode="decimal"',
    );
    expect(controlTag(markup, "new-contract-originalValue")).not.toContain(
      'type="number"',
    );
  });

  it("echoes typed amounts and rates in their own format", () => {
    const values = createContractDefaults("UTC");
    values.commercial.currencyCode = ECurrencyCode.USD;
    values.commercial.originalValue = "1500.5";
    values.commercial.retentionRate = "5";
    const markup = renderAllSteps({ values });

    // Formatted in the runtime's locale: "$1,500.50" or "US$1,500.50".
    expect(markup).toMatch(/(US)?\$1,500\.50\. Up to 2 decimal places\./);
    expect(markup).toContain("5% (500 basis points).");
    expect(controlTag(markup, "new-contract-originalValue")).toContain(
      'aria-describedby="new-contract-originalValue-description"',
    );
  });

  it("offers time zones from a list", () => {
    const markup = renderAllSteps();
    const select = markup.match(
      /<select[^>]*id="new-contract-timezone"[\s\S]*?<\/select>/,
    )?.[0];
    expect(select).toBeDefined();
    // React Hook Form selects the default through a ref in the browser.
    expect(select).toMatch(/<option[^>]*value="UTC"[^>]*>UTC<\/option>/);
    expect(select).toMatch(
      /<option[^>]*value="Africa\/Lagos"[^>]*>Africa\/Lagos<\/option>/,
    );
    expect(select).toMatch(
      /<option[^>]*value="America\/New_York"[^>]*>America\/New York<\/option>/,
    );
  });

  it("shows an error beside the field it concerns", () => {
    const markup = renderAllSteps({
      errors: {
        dates: {
          startDate: {
            type: "custom",
            message: "The start date must not be after the end date.",
          },
        },
      },
    });
    expect(controlTag(markup, "new-contract-startDate")).toContain(
      'new-contract-startDate-description new-contract-startDate-error"',
    );
    expect(controlTag(markup, "new-contract-startDate")).toContain(
      'aria-invalid="true"',
    );
    // The Input class list mentions "aria-invalid:", so match the attribute.
    expect(controlTag(markup, "new-contract-endDate")).not.toContain(
      'aria-invalid="true"',
    );
    expect(markup).toContain("The start date must not be after the end date.");
  });

  it("asks for no parent contract: subcontracts are retired", () => {
    const markup = renderAllSteps();
    expect(markup).not.toContain("new-contract-parentContractId");
    expect(markup).not.toContain("Parent contract");
  });

  it("checks every workspace by default", () => {
    expect(
      renderAllSteps().match(/role="checkbox"[^>]*aria-checked="true"/g),
    ).toHaveLength(3);
  });
});
