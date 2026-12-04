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
import type { Label } from '@/shared/api/types';
import { LABEL_SWATCH } from '@/shared/lib/labelColors';
import { Checkbox } from '@/shared/ui/Checkbox';
import { Popover } from '@/shared/ui/Popover';

const chipButton =
  'inline-flex h-8 items-center gap-1 rounded-lg bg-white/15 px-2.5 text-sm font-medium text-white transition-colors hover:bg-white/25 aria-expanded:bg-white/30';

interface Option<T extends string> {
  value: T;
  label: string;
  /** Shown before the label (label color) */
  icon?: ReactNode;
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
            label={
              option.icon ? (
                <span className="inline-flex items-center gap-2">
                  {option.icon}
                  {option.label}
                </span>
              ) : (
                option.label
              )
            }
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
  /** Board labels for the label filter */
  labels: Label[];
  /** Signed-in users can filter cards assigned to them */
  canFilterMine: boolean;
  className?: string;
}

function labelName(label: Label): string {
  return label.name || `${label.color[0]?.toUpperCase()}${label.color.slice(1)} label`;
}

/** Board filters (FR-SRC-02). */
export function FilterBar({
  filters,
  onChange,
  shown,
  total,
  labels,
  canFilterMine,
  className,
}: FilterBarProps) {
  const active = hasActiveFilters(filters);
  const labelOptions = labels.map((label) => ({
    value: label.id,
    label: labelName(label),
    icon: (
      <span aria-hidden="true" className={clsx('size-3 rounded-sm', LABEL_SWATCH[label.color])} />
    ),
  }));
  const chips = [
    ...(filters.assignedToMe
      ? [
          {
            key: 'assignee-me',
            label: 'Assigned to me',
            remove: () => onChange({ ...filters, assignedToMe: false }),
          },
        ]
      : []),
    ...filters.labels.flatMap((id) => {
      const label = labels.find((item) => item.id === id);
      // A deleted label filters nothing; drop it from the chips
      if (!label) return [];
      return [
        {
          key: `label-${id}`,
          label: `Label: ${labelName(label)}`,
          remove: () =>
            onChange({ ...filters, labels: filters.labels.filter((item) => item !== id) }),
        },
      ];
    }),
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
      {canFilterMine && (
        <button
          type="button"
          aria-pressed={filters.assignedToMe}
          onClick={() => onChange({ ...filters, assignedToMe: !filters.assignedToMe })}
          className={clsx(chipButton, filters.assignedToMe && 'bg-white! text-slate-900!')}
        >
          Assigned to me
        </button>
      )}
      {labelOptions.length > 0 && (
        <MultiSelect
          label="Labels"
          options={labelOptions}
          selected={filters.labels}
          onChange={(selected) => onChange({ ...filters, labels: selected })}
        />
      )}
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
