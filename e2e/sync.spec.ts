import { randomUUID } from 'node:crypto';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { docxFile } from './support/files';
import { annotate, expect, importFile, openDocument, test, watchForProblems } from './support/test';

const PNG_WIDTH = 1;

test('shares the library between two devices', async ({ browser, baseURL, contextOptions }) => {
  const title = `Shared ${randomUUID().slice(0, 8)}`;
  const contexts: BrowserContext[] = [];
  const problems: string[][] = [];
  const openDevice = async (from: Browser): Promise<Page> => {
    const context = await from.newContext({ ...contextOptions, baseURL });
    contexts.push(context);
    const page = await context.newPage();
    problems.push(watchForProblems(page, baseURL!));
    await page.goto('/');
    return page;
  };
  const sync = async (page: Page) => {
    await page.getByRole('button', { name: /sync/i }).first().click();
    await expect(page.getByText('Everything is synced.')).toBeVisible();
  };

  const laptop = await openDevice(browser);
  await importFile(laptop, await docxFile('shared.docx', title, 'Both devices see this line.'));
  await openDocument(laptop, title);
  await annotate(laptop, 'Both devices', 'Written on the laptop');
  await sync(laptop);

  const phone = await openDevice(browser);
  await openDocument(phone, title);
  await expect(phone.locator('mark')).toHaveText('Both devices');
  await expect
    .poll(() => phone.locator('article img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(PNG_WIDTH);
  const downloading = phone.waitForEvent('download');
  await phone.getByRole('button', { name: 'Original' }).click();
  expect((await downloading).suggestedFilename()).toBe('shared.docx');

  await phone.goto('/');
  await phone.getByLabel(`Actions for ${title}`).click();
  await phone.getByRole('menuitem', { name: 'Delete' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await sync(phone);

  await sync(laptop);
  await expect(laptop.getByText('Document not found.')).toBeVisible();

  expect(problems.flat()).toEqual([]);
  await Promise.all(contexts.map((context) => context.close()));
});

test('offers to sign in again when the session expires', async ({ page }) => {
  await page.route('**/api/sync*', (route) => route.fulfill({ status: 401, body: '{}' }));
  await page.goto('/?from=test');
  await expect(page.getByText('Your session expired. Sign in to keep syncing.')).toBeVisible();

  const navigation = page.waitForRequest(/\/api\/login/);
  await page.getByRole('button', { name: 'Sign in' }).click();
  expect(new URL((await navigation).url()).searchParams.get('to')).toBe('/?from=test');
});
