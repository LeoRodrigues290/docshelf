import { readFile } from 'node:fs/promises';
import { markdownFile } from './support/files';
import { annotate, expect, importFile, openDocument, test } from './support/test';

const CONTENT = `# Release notes

The new importer keeps the original layout of every file.

Search covers notes and quotes across the library.
`;

test.beforeEach(async ({ localPage: page }) => {
  await importFile(page, markdownFile('notes.md', CONTENT));
  await openDocument(page, 'Release notes');
});

test('creates, edits, finds and deletes an annotation', async ({ localPage: page }) => {
  await annotate(page, 'original layout', 'Check with design');

  await page.locator('mark').click();
  const details = page.getByRole('dialog', { name: /^Annotation/ });
  await expect(details.getByText('Check with design')).toBeVisible();
  await details.getByRole('button', { name: 'Edit annotation' }).click();
  await details.getByRole('textbox').fill('Approved by design');
  await details.getByRole('radio', { name: 'Blue' }).click();
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(details.getByText('Approved by design')).toBeVisible();
  await expect(page.locator('mark')).toHaveAttribute('data-color', 'blue');
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();

  await page.reload();
  await expect(page.locator('mark')).toHaveText('original layout');

  await page.goto('/');
  await page.keyboard.press('/');
  await page.getByLabel('Search all annotations').fill('approved');
  await page.getByRole('button', { name: /Approved by design/ }).click();
  await expect(details.getByText('Approved by design')).toBeVisible();
  await details.getByRole('button', { name: 'Delete annotation' }).click();
  await expect(page.locator('mark')).toHaveCount(0);
});

test('exports annotations and restores them from the file', async ({ localPage: page }) => {
  await annotate(page, 'notes and quotes', 'Keep this one');
  await page.getByRole('button', { name: 'Search annotations' }).click();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const exported = await readFile(await (await downloading).path());

  await page.keyboard.press('Escape');
  await page.locator('mark').click();
  await page.getByRole('button', { name: 'Delete annotation' }).click();
  await expect(page.locator('mark')).toHaveCount(0);

  await page.getByRole('button', { name: 'Search annotations' }).click();
  await page
    .locator('input[type="file"][accept*=".json"]')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: exported });
  await expect(page.getByText('Imported 1, updated 0, skipped 0.')).toBeVisible();
  await page.getByRole('button', { name: /Keep this one/ }).click();
  await expect(page.locator('mark')).toHaveText('notes and quotes');
});

test('annotates a paragraph selected with a triple click', async ({
  localPage: page,
  isMobile,
}) => {
  test.skip(isMobile, 'Triple click is a mouse gesture');
  await page.getByText('Search covers notes').click({ clickCount: 3 });
  await page.getByRole('button', { name: 'Annotate selected text' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('mark')).toHaveText(
    'Search covers notes and quotes across the library.',
  );
});

test('opens an annotation from the keyboard', async ({ localPage: page, isMobile }) => {
  test.skip(isMobile, 'Touch devices use the bottom sheet');
  await annotate(page, 'original layout', 'Reachable by keyboard');
  const mark = page.locator('mark');
  await mark.focus();
  await page.keyboard.press('Enter');
  const details = page.getByRole('dialog', { name: 'Annotation details' });
  await expect(details.getByText('Reachable by keyboard')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(details.getByRole('button', { name: 'Edit annotation' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
  await expect(mark).toBeFocused();
});
