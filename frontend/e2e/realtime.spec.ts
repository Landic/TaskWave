import { expect, test } from '@playwright/test';

import { call, cardTile, createBoard, registerAccount, signIn } from './helpers';

test('two people on one board see each other’s changes live', async ({ browser, request }) => {
  const owner = await registerAccount(request, 'Olga Owner');
  const mate = await registerAccount(request, 'Max Mate');
  const setup = await createBoard(request, owner, 'Sprint board', ['To do', 'Done']);
  await call(request, owner, 'POST', `/workspaces/${setup.workspaceId}/members`, {
    email: mate.email,
    role: 'member',
  });

  const ownerContext = await browser.newContext();
  const mateContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const matePage = await mateContext.newPage();
  await signIn(ownerPage, owner);
  await signIn(matePage, mate);
  await ownerPage.goto(`/boards/${setup.boardId}`);
  await matePage.goto(`/boards/${setup.boardId}`);

  // Both are online (the dev server may take a while to connect the sockets)
  await expect(ownerPage.getByText('2 online')).toBeVisible({ timeout: 20_000 });
  await expect(matePage.getByText('2 online')).toBeVisible({ timeout: 20_000 });

  // The owner adds a card: it appears for the mate without a reload
  const ownerTodo = ownerPage.getByRole('region', { name: 'To do' });
  await ownerTodo.getByRole('button', { name: 'Add card' }).click();
  const title = ownerTodo.getByRole('textbox', { name: 'New card title in To do' });
  await title.fill('Shared task');
  await title.press('Enter');
  await title.press('Escape');
  const mateTodo = matePage.getByRole('region', { name: 'To do' });
  await expect(cardTile(mateTodo, 'Shared task')).toBeVisible();

  // The mate moves it: the owner sees it in Done and gets a notice
  await cardTile(mateTodo, 'Shared task').click();
  const card = matePage.getByRole('dialog', { name: 'Shared task' });
  await card.getByRole('button', { name: 'Move', exact: true }).click();
  const move = matePage.getByRole('dialog', { name: 'Move card' });
  await move.getByLabel('List').selectOption({ label: 'Done' });
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(move).toBeHidden();

  const ownerDone = ownerPage.getByRole('region', { name: 'Done' });
  await expect(cardTile(ownerDone, 'Shared task')).toBeVisible();
  await expect(cardTile(ownerTodo, 'Shared task')).toHaveCount(0);
  await expect(ownerPage.getByText(/Max Mate moved “Shared task” to “Done”/)).toBeVisible();

  // The mate leaves: the owner is alone again
  await mateContext.close();
  await expect(ownerPage.getByText('2 online')).toBeHidden();
  await ownerContext.close();
});
