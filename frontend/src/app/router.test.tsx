import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { routes } from '@/app/router';
import { renderRoutes } from '@/test/render';
import { server } from '@/test/server';

describe('router', () => {
  it('shows API status on the home page', async () => {
    renderRoutes(routes, '/');

    expect(screen.getByText('TaskWave')).toBeInTheDocument();
    expect(await screen.findByText('API is up')).toBeInTheDocument();
  });

  it('reports unavailable API', async () => {
    server.use(http.get('*/health', () => HttpResponse.error()));

    renderRoutes(routes, '/');

    expect(await screen.findByText('API is unavailable')).toBeInTheDocument();
  });

  it('renders 404 page for unknown routes', () => {
    renderRoutes(routes, '/no-such-page');

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to home page' })).toHaveAttribute('href', '/');
  });
});
