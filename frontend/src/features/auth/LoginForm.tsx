import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { FormAlert } from '@/features/auth/FormAlert';
import { applyServerErrors, attemptsLeftMessage } from '@/features/auth/formErrors';
import { loginSchema, type LoginValues } from '@/features/auth/schemas';
import { login } from '@/features/auth/session';
import { isApiError } from '@/shared/api/errors';
import { Button } from '@/shared/ui/Button';
import { Checkbox } from '@/shared/ui/Checkbox';
import { Input } from '@/shared/ui/Input';

const FIELDS = ['email', 'password'] as const;

export function LoginForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', remember_me: true },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await login(values);
      // GuestOnly redirects once the session is set
    } catch (error) {
      if (isApiError(error, 'invalid_credentials')) {
        setError('password', { message: attemptsLeftMessage(error.detailNumber('attempts_left')) });
        return;
      }
      setFormError(applyServerErrors(error, FIELDS, setError));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {formError && <FormAlert message={formError} />}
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
        autoComplete="current-password"
        error={errors.password?.message}
        {...register('password')}
      />
      <Checkbox label="Remember me" {...register('remember_me')} />
      <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
        Sign in
      </Button>
    </form>
  );
}
