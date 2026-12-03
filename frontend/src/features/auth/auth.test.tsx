import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import { useSessionStore } from '@/features/auth/sessionStore';
import { apiError, signedInRefresh, testUser, tokenResponse } from '@/test/fixtures';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

const signInHeading = () => screen.findByRole('heading', { name: 'Welcome back' });

describe('session and route guards', () => {
  it('sends guests from protected pages to the sign-in page', async () => {
    renderRoutes(routes, '/');

    expect(await signInHeading()).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true');
  });

  it('restores the session from the refresh cookie on load', async () => {
    server.use(signedInRefresh);

    renderRoutes(routes, '/');

    expect(await screen.findByRole('heading', { name: 'Hi, Anna' })).toBeInTheDocument();
    expect(useSessionStore.getState().accessToken).toBe('access-1');
  });

  it('sends signed-in users away from the sign-in page', async () => {
    server.use(signedInRefresh);

    renderRoutes(routes, '/login');

    expect(await screen.findByRole('heading', { name: 'Hi, Anna' })).toBeInTheDocument();
  });

  it('signs out from the account menu', async () => {
    const user = userEvent.setup();
    let loggedOut = false;
    server.use(
      signedInRefresh,
      http.post('*/api/v1/auth/logout', () => {
        loggedOut = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes(routes, '/');

    await user.click(await screen.findByRole('button', { name: 'Account menu' }));
    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(within(menu).getByRole('menuitemradio', { name: 'System' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));

    expect(await signInHeading()).toBeInTheDocument();
    expect(loggedOut).toBe(true);
    expect(useSessionStore.getState().status).toBe('anonymous');
  });
});

describe('sign in', () => {
  it('validates the form before sending it', async () => {
    const user = userEvent.setup();
    renderRoutes(routes, '/login');
    await signInHeading();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');

    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
  });

  it('shows the number of attempts left for wrong credentials', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/login', () =>
        apiError(401, 'invalid_credentials', 'Invalid email or password', { attempts_left: 3 }),
      ),
    );
    renderRoutes(routes, '/login');
    await signInHeading();

    await user.type(screen.getByLabelText('Email'), 'anna@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-pass1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByText('Invalid email or password. 3 attempts left.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
  });

  it('reports a lockout with the waiting time', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/login', () =>
        apiError(429, 'too_many_attempts', 'Too many failed sign-in attempts', {
          retry_after: 600,
        }),
      ),
    );
    renderRoutes(routes, '/login');
    await signInHeading();

    await user.type(screen.getByLabelText('Email'), 'anna@example.com');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many failed sign-in attempts. Try again in 10 min.',
    );
  });

  it('signs in and sends the user back to the page they wanted', async () => {
    const user = userEvent.setup();
    let sent: unknown;
    server.use(
      http.post('*/api/v1/auth/login', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(tokenResponse());
      }),
    );
    renderRoutes(routes, '/');
    await signInHeading();

    await user.type(screen.getByLabelText('Email'), '  anna@example.com ');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByLabelText('Remember me'));
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Hi, Anna' })).toBeInTheDocument();
    expect(sent).toEqual({ email: 'anna@example.com', password: 'secret123', remember_me: false });
  });
});

describe('sign up', () => {
  it('switches tabs and checks the password policy', async () => {
    const user = userEvent.setup();
    renderRoutes(routes, '/login');
    await signInHeading();

    await user.click(screen.getByRole('tab', { name: 'Sign up' }));
    expect(await screen.findByRole('heading', { name: 'Create an account' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Name'), 'Anna');
    await user.type(screen.getByLabelText('Email'), 'anna@example.com');
    await user.type(screen.getByLabelText('Password'), 'onlyletters');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('Password must contain at least one letter and one digit'),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), 'a1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(
      await screen.findByText('Password must be at least 8 characters long'),
    ).toBeInTheDocument();
  });

  it('shows a taken email next to the field', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/register', () =>
        apiError(409, 'email_taken', 'A user with this email already exists'),
      ),
    );
    renderRoutes(routes, '/register');
    await screen.findByRole('heading', { name: 'Create an account' });

    await user.type(screen.getByLabelText('Name'), 'Anna');
    await user.type(screen.getByLabelText('Email'), 'anna@example.com');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('An account with this email already exists'),
    ).toBeInTheDocument();
  });

  it('creates the account and opens the home page', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/v1/auth/register', () =>
        HttpResponse.json(tokenResponse('access-2', { ...testUser, name: 'Ira Sergeevna' }), {
          status: 201,
        }),
      ),
    );
    renderRoutes(routes, '/register');
    await screen.findByRole('heading', { name: 'Create an account' });

    await user.type(screen.getByLabelText('Name'), 'Ira Sergeevna');
    await user.type(screen.getByLabelText('Email'), 'ira@example.com');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Hi, Ira' })).toBeInTheDocument();
  });
});
