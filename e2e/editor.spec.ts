import type { Page } from '@playwright/test';
import { markdownFile } from './support/files';
import { annotate, expect, importFile, openDocument, test } from './support/test';

async function insertAtStart(page: Page, text: string): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.insertText(text);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
}

test('keeps annotations attached when the text around them changes', async ({
  localPage: page,
}) => {
  await importFile(
    page,
    markdownFile('plan.md', '# Plan\n\nShip the **first** version in March.\n\nReview in April.'),
  );
  await openDocument(page, 'Plan');
  await annotate(page, 'version in March', 'Confirm the date');

  await page.getByRole('button', { name: 'Edit document' }).click();
  await insertAtStart(page, 'A new opening paragraph.\n\n');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved. 1 annotation(s) anchored.')).toBeVisible();

  await page.getByRole('link', { name: 'Reader' }).click();
  await expect(page.locator('.cm-content')).toBeHidden();
  await expect(page.getByText('A new opening paragraph.')).toBeVisible();
  await expect(page.locator('mark')).toHaveText('version in March');
});

test('asks before discarding unsaved edits', async ({ localPage: page }) => {
  const chapter = (n: number) => `# Chapter ${n}\n\n${`Body of chapter ${n}. `.repeat(600)}`;
  await importFile(page, markdownFile('book.md', `${chapter(1)}\n\n${chapter(2)}`));
  await openDocument(page, 'Chapter 1');
  await page.getByRole('button', { name: 'Edit document' }).click();

  const sections = page.getByLabel('Select section to edit');
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' });
  await insertAtStart(page, 'Draft one. ');
  await sections.selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.locator('.cm-content')).toContainText('Draft one.');

  await sections.selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.cm-content')).toContainText('Body of chapter 2.');

  await insertAtStart(page, 'Draft two. ');
  await page.getByRole('link', { name: 'Reader' }).click();
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('.cm-content')).toBeHidden();
  await expect(page.getByText('Draft one.')).toBeVisible();
});
