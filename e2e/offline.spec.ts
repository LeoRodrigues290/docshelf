import { markdownFile } from './support/files';
import { expect, importFile, openDocument, test } from './support/test';

test.use({ serviceWorkers: 'allow' });

test('opens and reads documents without a connection', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await importFile(page, markdownFile('trip.md', '# Trip checklist\n\nPassport and tickets.'));

  await context.setOffline(true);
  await page.reload();
  await openDocument(page, 'Trip checklist');
  await expect(page.getByText('Passport and tickets.')).toBeVisible();

  await page.getByRole('button', { name: /sync/i }).first().click();
  await expect(page.getByText('You are offline.', { exact: false })).toBeVisible();
});
