import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@workspace/ui/components/native-select";
import { cn } from "@/lib/utils";

export interface FilterSelectOption {
  value: string;
  label: string;
  /** Lists the option under this heading, with the others that share it. */
  group?: string;
}

/**
 * One table filter as its own dropdown, which applies at once. The label is
 * for assistive technology; the first option says what it shows.
 */
export function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
  className,
}: {
  id: string;
  label: string;
  value: string;
  options: readonly FilterSelectOption[];
  onChange: (value: string) => void;
  /** Sizes it within its row. */
  className?: string;
}) {
  const groups = [
    ...new Set(options.flatMap(({ group }) => (group ? [group] : []))),
  ];
  const item = (option: FilterSelectOption) => (
    <NativeSelectOption key={option.value} value={option.value}>
      {option.label}
    </NativeSelectOption>
  );
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <NativeSelect
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full"
      >
        {options.filter(({ group }) => !group).map(item)}
        {groups.map((group) => (
          <NativeSelectOptGroup key={group} label={group}>
            {options.filter((option) => option.group === group).map(item)}
          </NativeSelectOptGroup>
        ))}
      </NativeSelect>
    </div>
  );
}
