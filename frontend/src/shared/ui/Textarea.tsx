import { clsx } from 'clsx';
import { forwardRef, type ReactNode, type TextareaHTMLAttributes } from 'react';

import { Field } from '@/shared/ui/Field';
import { controlClass } from '@/shared/ui/fieldStyles';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: ReactNode;
  error?: string;
  hint?: ReactNode;
  containerClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, containerClassName, className, id, rows = 3, ...rest },
  ref,
) {
  return (
    <Field id={id} label={label} error={error} hint={hint} className={containerClassName}>
      {({ id: controlId, invalid, describedBy }) => (
        <textarea
          ref={ref}
          id={controlId}
          rows={rows}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={clsx(controlClass(invalid), 'resize-y py-2.5', className)}
          {...rest}
        />
      )}
    </Field>
  );
});
