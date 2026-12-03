import { clsx } from 'clsx';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, className, id, ...rest },
  ref,
) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  return (
    <div className={clsx('flex items-center gap-2.5', className)}>
      <input
        ref={ref}
        id={controlId}
        type="checkbox"
        className="size-5 shrink-0 cursor-pointer rounded border-slate-300 accent-primary-600 dark:accent-primary-400"
        {...rest}
      />
      <label
        htmlFor={controlId}
        className="cursor-pointer text-sm text-slate-700 dark:text-slate-300"
      >
        {label}
      </label>
    </div>
  );
});
