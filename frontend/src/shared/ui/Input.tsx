import { clsx } from 'clsx';
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

import { Field } from '@/shared/ui/Field';
import { controlClass } from '@/shared/ui/fieldStyles';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: ReactNode;
  labelAction?: ReactNode;
  error?: string;
  hint?: ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, labelAction, error, hint, containerClassName, className, id, ...rest },
  ref,
) {
  return (
    <Field
      id={id}
      label={label}
      labelAction={labelAction}
      error={error}
      hint={hint}
      className={containerClassName}
    >
      {({ id: controlId, invalid, describedBy }) => (
        <input
          ref={ref}
          id={controlId}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={clsx(controlClass(invalid), 'h-11', className)}
          {...rest}
        />
      )}
    </Field>
  );
});
