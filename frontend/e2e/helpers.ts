import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** One password for the accounts of a run: letters and a digit, as the sign-up rules want. */
export const PASSWORD = `E2e-${Math.random().toString(36).slice(2, 10)}7`;

export function uniqueEmail(prefix: string): string {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `e2e-${prefix}-${suffix}@example.com`;
}

export interface Account {
  name: string;
  email: string;
  token: string;
}

/** Signs up through the API (faster than the form when sign-up is not what is tested). */
export async function registerAccount(request: APIRequestContext, name: string): Promise<Account> {
  const email = uniqueEmail(name.split(' ')[0]?.toLowerCase() ?? 'user');
  const response = await request.post('/api/v1/auth/register', {
    data: { name, email, password: PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(201);
  const body = (await response.json()) as { access_token: string };
  return { name, email, token: body.access_token };
}

/** An authorized API call that must succeed; returns the JSON body. */
export async function call<T>(
  request: APIRequestContext,
  account: Account,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  data?: unknown,
): Promise<T> {
  const response = await request.fetch(`/api/v1${url}`, {
    method,
    data,
    headers: { Authorization: `Bearer ${account.token}` },
  });
  expect(response.ok(), `${method} ${url}: ${await response.text()}`).toBe(true);
  return (await response.json()) as T;
}

export interface BoardSetup {
  workspaceId: string;
  boardId: string;
  lists: Record<string, string>;
}

/** A team workspace with a board and lists, owned by the account. */
export async function createBoard(
  request: APIRequestContext,
  owner: Account,
  title: string,
  lists: string[],
): Promise<BoardSetup> {
  const workspace = await call<{ id: string }>(request, owner, 'POST', '/workspaces', {
    name: `${title} team`,
  });
  const board = await call<{ id: string }>(
    request,
    owner,
    'POST',
    `/workspaces/${workspace.id}/boards`,
    { title },
  );
  const ids: Record<string, string> = {};
  for (const name of lists) {
    const list = await call<{ id: string }>(request, owner, 'POST', `/boards/${board.id}/lists`, {
      title: name,
    });
    ids[name] = list.id;
  }
  return { workspaceId: workspace.id, boardId: board.id, lists: ids };
}

export async function signIn(page: Page, account: Account): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const firstName = account.name.split(' ')[0] ?? account.name;
  await expect(page.getByRole('heading', { name: `Hi, ${firstName}` })).toBeVisible();
}

/** The card tile on the board (a button named after the card). */
export function cardTile(scope: Page | ReturnType<Page['getByRole']>, title: string) {
  return scope.getByRole('button', { name: new RegExp(title) });
}

/** Waits until a just-added card is saved: until then it is busy and does not open. */
export async function expectSaved(scope: Page | ReturnType<Page['getByRole']>, title: string) {
  const card = scope.getByRole('article', { name: title });
  await expect(card).toBeVisible();
  await expect(card).not.toHaveAttribute('aria-busy', 'true');
}
