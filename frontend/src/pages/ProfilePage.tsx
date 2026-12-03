import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { applyServerErrors } from '@/features/auth/formErrors';
import { newPassword } from '@/features/auth/schemas';
import { useCurrentUser, useSessionStore } from '@/features/auth/sessionStore';
import { apiRequest } from '@/shared/api/client';
import { ApiError } from '@/shared/api/errors';
import type { PasswordChange, TokenResponse, User, UserUpdate } from '@/shared/api/types';
import { useThemeStore, type ThemePreference } from '@/shared/lib/theme';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { toast } from '@/shared/ui/toast';

const profileSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(100, 'At most 100 characters'),
});

const passwordSchema = z
  .object({
    current_password: z.string().min(1, 'Enter your current password'),
    new_password: newPassword,
    confirm: z.string(),
  })
  .refine((values) => values.new_password === values.confirm, {
    path: ['confirm'],
    message: 'Passwords do not match',
  });

type ProfileValues = z.infer<typeof profileSchema>;
type PasswordValues = z.infer<typeof passwordSchema>;

const cardClass =
  'flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-ink-700 dark:bg-ink-900';

function ProfileForm() {
  const user = useCurrentUser();
  const setUser = useSessionStore((state) => state.setUser);
  const update = useMutation({
    mutationFn: (body: UserUpdate) => apiRequest<User>('/users/me', { method: 'PATCH', body }),
  });
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    values: { name: user.name },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      setUser(await update.mutateAsync(values));
      toast.success('Profile updated');
    } catch (error) {
      setFormError(applyServerErrors(error, ['name'], setError));
    }
  });

  return (
    <section aria-labelledby="profile-heading" className={cardClass}>
      <h2 id="profile-heading" className="font-semibold">
        Profile
      </h2>
      <div className="flex items-center gap-4">
        <Avatar user={user} size="lg" decorative />
        <div className="min-w-0">
          <p className="truncate font-semibold">{user.name}</p>
          <p className="truncate text-sm text-slate-500 dark:text-slate-400">{user.email}</p>
        </div>
      </div>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {formError}
          </p>
        )}
        <Input
          label="Name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <Input label="Email" value={user.email} readOnly disabled hint="Email cannot be changed." />
        <Button type="submit" className="self-start" loading={isSubmitting} disabled={!isDirty}>
          Save
        </Button>
      </form>
    </section>
  );
}

function PasswordForm() {
  const setSession = useSessionStore((state) => state.setSession);
  const change = useMutation({
    mutationFn: (body: PasswordChange) =>
      apiRequest<TokenResponse>('/auth/password', { method: 'POST', body }),
  });
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current_password: '', new_password: '', confirm: '' },
  });

  const onSubmit = handleSubmit(async ({ current_password, new_password }) => {
    setFormError(null);
    try {
      const tokens = await change.mutateAsync({ current_password, new_password });
      setSession(tokens.access_token, tokens.user);
      reset();
      toast.success('Password changed. Other devices were signed out.');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_password') {
        setError('current_password', { message: 'Current password is incorrect' });
        return;
      }
      setFormError(applyServerErrors(error, ['current_password', 'new_password'], setError));
    }
  });

  return (
    <section aria-labelledby="password-heading" className={cardClass}>
      <div>
        <h2 id="password-heading" className="font-semibold">
          Password
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Changing the password signs you out on every other device.
        </p>
      </div>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {formError}
          </p>
        )}
        <Input
          label="Current password"
          type="password"
          autoComplete="current-password"
          error={errors.current_password?.message}
          {...register('current_password')}
        />
        <Input
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters with a letter and a digit."
          error={errors.new_password?.message}
          {...register('new_password')}
        />
        <Input
          label="Repeat new password"
          type="password"
          autoComplete="new-password"
          error={errors.confirm?.message}
          {...register('confirm')}
        />
        <Button type="submit" className="self-start" loading={isSubmitting}>
          Change password
        </Button>
      </form>
    </section>
  );
}

function AppearanceForm() {
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);
  return (
    <section aria-labelledby="appearance-heading" className={cardClass}>
      <h2 id="appearance-heading" className="font-semibold">
        Appearance
      </h2>
      <Select
        label="Theme"
        containerClassName="sm:max-w-xs"
        value={preference}
        onChange={(event) => setPreference(event.target.value as ThemePreference)}
        options={[
          { value: 'system', label: 'Same as system' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
      />
    </section>
  );
}

/** /settings/profile — name, password and theme. */
export function ProfilePage() {
  useEffect(() => {
    document.title = 'Profile · TaskWave';
  }, []);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-bold tracking-tight">Account settings</h1>
      <ProfileForm />
      <PasswordForm />
      <AppearanceForm />
    </div>
  );
}
