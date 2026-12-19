"use client";

import { useId, useRef, useState, type Ref } from "react";
import { RiCalendarLine } from "@remixicon/react";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { Input } from "@workspace/ui/components/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import type { FormControlProps } from "@/components/forms/form-field";
import { formatCalendarDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/** How far the year list reaches when the field sets no `min` or `max`. */
const YEARS_BACK = 30;
const YEARS_AHEAD = 30;

/** `YYYY-MM-DD` as local midnight, which is how the calendar names days. */
function toDay(value: string | undefined): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function toValue(day: Date): string {
  const pad = (part: number, length: number) =>
    String(part).padStart(length, "0");
  return `${pad(day.getFullYear(), 4)}-${pad(day.getMonth() + 1, 2)}-${pad(day.getDate(), 2)}`;
}

type PickerControlProps = Omit<FormControlProps, "aria-required">;

interface DatePickerProps extends PickerControlProps {
  /** A calendar date as `YYYY-MM-DD`, or "" when none is chosen. */
  value: string;
  onValueChange: (value: string) => void;
  /** First and last days that can be chosen, as `YYYY-MM-DD`. */
  min?: string;
  max?: string;
  /** Required fields offer no Clear button. */
  "aria-required"?: true;
  /** Shown while no date is chosen. */
  placeholder?: string;
  /** Shows the date as text that can be read and copied but not changed. */
  readOnly?: boolean;
  disabled?: boolean;
  onBlur?: () => void;
  ref?: Ref<HTMLButtonElement>;
  className?: string;
}

/** Chooses a calendar date from a calendar in a popover. */
export function DatePicker({
  id,
  value,
  onValueChange,
  min,
  max,
  placeholder = "Pick a date",
  readOnly = false,
  disabled = false,
  onBlur,
  ref,
  className,
  "aria-required": required,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const valueId = useId();
  const calendarRef = useRef<HTMLDivElement>(null);

  if (readOnly) {
    return (
      <Input
        id={id}
        value={formatCalendarDate(value, { fallback: "" })}
        readOnly
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className={className}
      />
    );
  }

  const selected = toDay(value);
  const first = toDay(min);
  const last = toDay(max);
  const today = new Date();
  const year = today.getFullYear();
  const selectedYear = selected?.getFullYear() ?? year;
  const startMonth =
    first ?? new Date(Math.min(year - YEARS_BACK, selectedYear), 0);
  const endMonth =
    last ?? new Date(Math.max(year + YEARS_AHEAD, selectedYear), 11);
  const initialMonth =
    selected ??
    (first && first > today ? first : last && last < today ? last : today);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) onBlur?.();
  }

  function choose(next: string) {
    onValueChange(next);
    changeOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger
        render={
          <Button
            ref={ref}
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-invalid={invalid}
            // The label names the button, so its text isn't read: the chosen
            // date is given as part of the description instead.
            aria-describedby={[valueId, describedBy].filter(Boolean).join(" ")}
            className={cn(
              "w-full min-w-0 justify-between border-field-border bg-input/50 px-3 text-base font-normal md:text-sm dark:bg-input/50",
              className,
            )}
          />
        }
      >
        <span
          id={valueId}
          className={cn("truncate", !selected && "text-muted-foreground")}
        >
          {formatCalendarDate(value, { fallback: placeholder })}
        </span>
        <RiCalendarLine
          aria-hidden="true"
          className="size-4 text-muted-foreground"
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Choose a date"
        className="w-auto gap-0 p-0"
        // Start on the chosen day (or today), not the previous-month button.
        initialFocus={() =>
          calendarRef.current?.querySelector<HTMLElement>(
            'td button[tabindex="0"]',
          ) ?? true
        }
      >
        <div ref={calendarRef}>
          <Calendar
            mode="single"
            required
            captionLayout="dropdown"
            selected={selected}
            defaultMonth={initialMonth}
            startMonth={startMonth}
            endMonth={endMonth}
            disabled={[
              ...(first ? [{ before: first }] : []),
              ...(last ? [{ after: last }] : []),
            ]}
            onSelect={(day) => choose(toValue(day))}
            classNames={{
              dropdown_root:
                "relative rounded-lg px-1.5 py-1 has-focus-visible:ring-3 has-focus-visible:ring-ring/30",
            }}
            className="[--cell-size:--spacing(10)] sm:[--cell-size:--spacing(8)]"
          />
        </div>
        {value && !required ? (
          <div className="border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => choose("")}
            >
              Clear date
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

interface DateTimePickerProps extends FormControlProps {
  /** A local date and time as `YYYY-MM-DDTHH:mm`, or "". */
  value: string;
  onValueChange: (value: string) => void;
  /** Names the time box, such as "Time it happened". */
  timeLabel: string;
}

function dateTimeParts(value: string) {
  const [date = "", time = ""] = value.split("T");
  return { date, time: time.slice(0, 5), value };
}

/**
 * Chooses a date from the calendar and a time beside it. Until both are set
 * the value is "", so a half-filled field is never saved with a guessed time.
 */
export function DateTimePicker({
  value,
  onValueChange,
  timeLabel,
  ...control
}: DateTimePickerProps) {
  const [draft, setDraft] = useState(() => dateTimeParts(value));
  // A value set from outside, such as a form reset, replaces the draft.
  const parts = draft.value === value ? draft : dateTimeParts(value);

  function change(patch: { date?: string; time?: string }) {
    const { date, time } = { ...parts, ...patch };
    const next = date && time ? `${date}T${time}` : "";
    setDraft({ date, time, value: next });
    if (next !== value) onValueChange(next);
  }

  return (
    <div className="flex gap-2">
      <DatePicker
        {...control}
        value={parts.date}
        onValueChange={(date) => change({ date })}
        className="flex-1"
      />
      <Input
        type="time"
        aria-label={timeLabel}
        aria-required={control["aria-required"]}
        aria-invalid={control["aria-invalid"]}
        aria-describedby={control["aria-describedby"]}
        value={parts.time}
        onChange={(event) => change({ time: event.target.value })}
        className="w-32 shrink-0"
      />
    </div>
  );
}
