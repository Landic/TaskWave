import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import { forwardRef, type ReactNode, type SelectHTMLAttributes } from 'react';

import { Field } from '@/shared/ui/Field';
import { controlClass } from '@/shared/ui/fieldStyles';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: ReactNode;
  error?: string;
  hint?: ReactNode;
  options: SelectOption[];
  containerClassName?: string;
}

/** Native select: keyboard and screen-reader friendly out of the box. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, options, containerClassName, className, id, ...rest },
  ref,
) {
  return (
    <Field id={id} label={label} error={error} hint={hint} className={containerClassName}>
      {({ id: controlId, invalid, describedBy }) => (
        <div className="relative">
          <select
            ref={ref}
            id={controlId}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={clsx(controlClass(invalid), 'h-11 appearance-none pr-10', className)}
            {...rest}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
        </div>
      )}
    </Field>
  );
});
