import { clsx } from 'clsx';
import { useId, type ReactNode } from 'react';

export interface FieldProps {
  label?: ReactNode;
  /** Element on the right side of the label row (e.g. a link) */
  labelAction?: ReactNode;
  error?: string;
  hint?: ReactNode;
  className?: string;
  id?: string;
  children: (control: {
    id: string;
    invalid: boolean;
    describedBy: string | undefined;
  }) => ReactNode;
}

/** Label + control + hint/error with correct aria wiring. */
export function Field({ label, labelAction, error, hint, className, id, children }: FieldProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const errorId = `${controlId}-error`;
  const hintId = `${controlId}-hint`;
  const describedBy =
    [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      {(label || labelAction) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label htmlFor={controlId} className="text-sm font-medium">
              {label}
            </label>
          )}
          {labelAction}
        </div>
      )}
      {children({ id: controlId, invalid: Boolean(error), describedBy })}
      {error && (
        <p id={errorId} className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="text-sm text-slate-500 dark:text-slate-400">
          {hint}
        </p>
      )}
    </div>
  );
}
