import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { FormAlert } from '@/features/auth/FormAlert';
import { applyServerErrors } from '@/features/auth/formErrors';
import { PASSWORD_MIN_LENGTH, registerSchema, type RegisterValues } from '@/features/auth/schemas';
import { register as registerUser } from '@/features/auth/session';
import { isApiError } from '@/shared/api/errors';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Checkbox';
import { Input } from '@/shared/ui/Input';

const FIELDS = ['name', 'email', 'password'] as const;

export function RegisterForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', remember_me: true },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await registerUser(values);
    } catch (error) {
      if (isApiError(error, 'email_taken')) {
        setError('email', { message: 'An account with this email already exists' });
        return;
      }
      setFormError(applyServerErrors(error, FIELDS, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {formError && <FormAlert message={formError} />}
      <Input
        label="Name"
        autoComplete="name"
        placeholder="Anna Kovaleva"
        error={errors.name?.message}
        {...register('name')}
      />
      <Input
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="anna@example.com"
        error={errors.email?.message}
        {...register('email')}
      />
      <Input
        label="Password"
        type="password"
        autoComplete="new-password"
        hint={`At least ${PASSWORD_MIN_LENGTH} characters, including a letter and a digit`}
        error={errors.password?.message}
        {...register('password')}
      />
      <Checkbox label="Remember me" {...register('remember_me')} />
      <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
        Create account
      </Button>
    </form>
  );
}
