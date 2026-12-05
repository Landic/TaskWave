import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { useSessionStore } from '@/features/auth/sessionStore';
import { useThemeStore } from '@/shared/lib/theme';
import { useToastStore } from '@/shared/ui/toast';
import { server } from '@/test/server';

// findBy*/waitFor: rendering whole routes can take more than a second under load
// (the card window is a lazy chunk: its first import is slow under coverage)
configure({ asyncUtilTimeout: 8000 });

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  // Stores are module singletons: reset them so tests stay independent
  useSessionStore.setState({ status: 'unknown', user: null, accessToken: null });
  useThemeStore.setState({ preference: 'system' });
  useToastStore.setState({ toasts: [] });
  localStorage.clear();
  document.documentElement.className = '';
});
afterAll(() => server.close());
