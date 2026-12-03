import { clsx } from 'clsx';
import { ChevronDown, Filter, X } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  DUE_FILTERS,
  EMPTY_FILTERS,
  PRIORITIES,
  hasActiveFilters,
  type BoardFilters,
} from '@/features/board/filters';
import { Checkbox } from '@/shared/ui/Checkbox';
import { Popover } from '@/shared/ui/Popover';

const chipButton =
  'inline-flex h-8 items-center gap-1 rounded-lg bg-white/15 px-2.5 text-sm font-medium text-white transition-colors hover:bg-white/25 aria-expanded:bg-white/30';

interface Option<T extends string> {
  value: T;
  label: string;
}

interface MultiSelectProps<T extends string> {
  label: string;
  options: Option<T>[];
  selected: T[];
  onChange: (values: T[]) => void;
}

function MultiSelect<T extends string>({
  label,
  options,
  selected,
  onChange,
}: MultiSelectProps<T>) {
  const toggle = (value: T) =>
    onChange(
      selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value],
    );
  return (
    <Popover
      label={`${label} filter`}
      align="start"
      className="w-56 p-3"
      trigger={({ ref, ...props }) => (
        <button ref={ref} type="button" className={chipButton} {...props}>
          {label}
          {selected.length > 0 && (
            <span className="rounded bg-white px-1 text-xs font-semibold text-slate-900">
              {selected.length}
            </span>
          )}
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      )}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
          {label}
        </legend>
        {options.map((option) => (
          <Checkbox
            key={option.value}
            label={option.label}
            checked={selected.includes(option.value)}
            onChange={() => toggle(option.value)}
          />
        ))}
      </fieldset>
    </Popover>
  );
}

function Chip({
  children,
  onRemove,
  label,
}: {
  children: ReactNode;
  onRemove: () => void;
  label: string;
}) {
  return (
    <span className="inline-flex h-7 items-center gap-1 rounded-full bg-white py-0.5 pr-1 pl-2.5 text-xs font-medium text-slate-900">
      {children}
      <button
        type="button"
        aria-label={`Remove filter: ${label}`}
        onClick={onRemove}
        className="inline-flex size-5 items-center justify-center rounded-full hover:bg-slate-200"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

interface FilterBarProps {
  filters: BoardFilters;
  onChange: (filters: BoardFilters) => void;
  /** "x of y cards" when a filter is on */
  shown: number;
  total: number;
  className?: string;
}

/** Board filters (FR-SRC-02). Labels and assignees join with card details (T10). */
export function FilterBar({ filters, onChange, shown, total, className }: FilterBarProps) {
  const active = hasActiveFilters(filters);
  const chips = [
    ...filters.due.map((value) => ({
      key: `due-${value}`,
      label: DUE_FILTERS.find((option) => option.value === value)?.label ?? value,
      remove: () => onChange({ ...filters, due: filters.due.filter((item) => item !== value) }),
    })),
    ...filters.priority.map((value) => ({
      key: `priority-${value}`,
      label: `${PRIORITIES.find((option) => option.value === value)?.label ?? value} priority`,
      remove: () =>
        onChange({ ...filters, priority: filters.priority.filter((item) => item !== value) }),
    })),
  ];

  return (
    <div
      role="group"
      aria-label="Filters"
      className={clsx('flex flex-wrap items-center gap-2 text-white', className)}
    >
      <Filter className="size-4 text-white/80" aria-hidden="true" />
      <MultiSelect
        label="Due"
        options={DUE_FILTERS}
        selected={filters.due}
        onChange={(due) => onChange({ ...filters, due })}
      />
      <MultiSelect
        label="Priority"
        options={PRIORITIES}
        selected={filters.priority}
        onChange={(priority) => onChange({ ...filters, priority })}
      />
      {chips.map((chip) => (
        <Chip key={chip.key} label={chip.label} onRemove={chip.remove}>
          {chip.label}
        </Chip>
      ))}
      {active && (
        <>
          <button
            type="button"
            onClick={() => onChange(EMPTY_FILTERS)}
            className="h-8 rounded-lg px-2 text-sm font-medium text-white underline-offset-2 hover:underline"
          >
            Clear all
          </button>
          <span role="status" className="text-sm text-white/85">
            {shown} of {total} cards
          </span>
        </>
      )}
    </div>
  );
}
