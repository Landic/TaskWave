import { expect, test, type Page } from '@playwright/test';

import { cardTile, expectSaved, createBoard, registerAccount, signIn } from './helpers';

/** The page itself never scrolls sideways (the board canvas scrolls inside). */
async function expectNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test('works on a 360 px phone', async ({ page, request }) => {
  const account = await registerAccount(request, 'Pavel Phone');
  const setup = await createBoard(request, account, 'Phone board', ['To do', 'Doing']);

  await signIn(page, account);
  await expectNoPageOverflow(page);

  await page.goto(`/boards/${setup.boardId}`);
  await expect(page.getByRole('heading', { name: 'Phone board', level: 1 })).toBeVisible();
  await expectNoPageOverflow(page);

  const todo = page.getByRole('region', { name: 'To do' });
  await todo.getByRole('button', { name: 'Add card' }).click();
  const title = todo.getByRole('textbox', { name: 'New card title in To do' });
  await title.fill('Call the client');
  await title.press('Enter');
  await title.press('Escape');
  await expectSaved(todo, 'Call the client');
  await cardTile(todo, 'Call the client').click();

  // The card window fills the narrow screen and fits in it
  const card = page.getByRole('dialog', { name: 'Call the client' });
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  expect(box?.width).toBeLessThanOrEqual(360);
  expect(box?.width).toBeGreaterThan(300);
  await expectNoPageOverflow(page);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();

  // Search opens from the header on a phone
  await page
    .getByRole('button', { name: /search/i })
    .first()
    .click();
  const search = page.getByRole('combobox', { name: 'Search cards' }).last();
  await search.fill('client');
  await expect(page.getByRole('option', { name: /Call the client/ })).toBeVisible();
});
