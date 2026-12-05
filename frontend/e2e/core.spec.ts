import { expect, test } from '@playwright/test';

import { cardTile, expectSaved, PASSWORD, uniqueEmail } from './helpers';

test('a new user signs up, builds a board, comments on a card and moves it', async ({ page }) => {
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.getByLabel('Name').fill('Anna Flow');
  await page.getByLabel('Email').fill(uniqueEmail('anna'));
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Hi, Anna' })).toBeVisible();

  // A board in the personal workspace
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Board' }).click();
  const create = page.getByRole('dialog', { name: 'Create board' });
  await create.getByLabel('Title').fill('Launch plan');
  await create.getByRole('button', { name: 'Create board' }).click();
  await expect(page.getByRole('heading', { name: 'Launch plan', level: 1 })).toBeVisible();

  // Two lists, one card
  await page.getByRole('button', { name: 'Add a list' }).click();
  const listTitle = page.getByRole('textbox', { name: 'New list title' });
  await listTitle.fill('To do');
  await listTitle.press('Enter');
  const todo = page.getByRole('region', { name: 'To do' });
  await expect(todo).toBeVisible();
  await listTitle.fill('Done');
  await listTitle.press('Enter');
  const done = page.getByRole('region', { name: 'Done' });
  await expect(done).toBeVisible();
  await listTitle.press('Escape');

  await todo.getByRole('button', { name: 'Add card' }).click();
  const cardTitle = todo.getByRole('textbox', { name: 'New card title in To do' });
  await cardTitle.fill('Write the spec');
  await cardTitle.press('Enter');
  await expect(cardTile(todo, 'Write the spec')).toBeVisible();
  await cardTitle.press('Escape');

  // The card window: a comment, then a move to Done
  await expectSaved(todo, 'Write the spec');
  await cardTile(todo, 'Write the spec').click();
  const card = page.getByRole('dialog', { name: 'Write the spec' });
  await expect(card).toBeVisible();
  await card.getByRole('combobox', { name: 'Write a comment' }).fill('Looks good to me');
  await card.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(card.getByText('Looks good to me')).toBeVisible();

  await card.getByRole('button', { name: 'Move', exact: true }).click();
  const move = page.getByRole('dialog', { name: 'Move card' });
  await move.getByLabel('List').selectOption({ label: 'Done' });
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(move).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();

  await expect(cardTile(done, 'Write the spec')).toBeVisible();
  await expect(cardTile(todo, 'Write the spec')).toHaveCount(0);

  // Everything was saved
  await page.reload();
  await expect(
    cardTile(page.getByRole('region', { name: 'Done' }), 'Write the spec'),
  ).toBeVisible();
  await cardTile(page.getByRole('region', { name: 'Done' }), 'Write the spec').click();
  await expect(
    page.getByRole('dialog', { name: 'Write the spec' }).getByText('Looks good to me'),
  ).toBeVisible();
});
