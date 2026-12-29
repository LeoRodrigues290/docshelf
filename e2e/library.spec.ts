import { markdownFile, pdfFile } from './support/files';
import { expect, importFile, openDocument, test } from './support/test';

test('organizes documents in folders', async ({ localPage: page }) => {
  const card = (name: string) => page.getByRole('button', { name: `${name} Folder` });
  const createFolder = async (name: string) => {
    await page.getByRole('button', { name: 'New Folder' }).click();
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(card(name)).toBeVisible();
  };
  await createFolder('Drafts');
  await createFolder('Archive');

  await page.getByLabel('Actions for Drafts').click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Specs');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card('Specs')).toBeVisible();

  await page.getByLabel('Actions for Specs').click();
  await page.getByRole('menuitem', { name: 'Move to...' }).click();
  await page.getByRole('option', { name: 'Archive' }).click();
  await page.getByRole('button', { name: 'Move here' }).click();
  await expect(card('Specs')).toBeHidden();

  await card('Archive').click();
  await expect(card('Specs')).toBeVisible();
  await importFile(page, markdownFile('guide.md', '# Setup guide\n\nHello.'));

  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByLabel('Search library by name').fill('setup');
  await expect(page.getByText('Setup guide')).toBeVisible();
  await expect(card('Archive')).toBeHidden();
});

test('dialogs trap focus and give it back', async ({ localPage: page }) => {
  const trigger = page.getByRole('button', { name: 'New Folder' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'New Folder' });
  await expect(dialog.getByRole('textbox')).toBeFocused();

  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  await expect(dialog.locator(':focus')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('reads a PDF as text and in its original layout', async ({ localPage: page }) => {
  const topics = ['Research', 'Design', 'Build', 'Testing', 'Launch', 'Support'];
  const pages = [...topics, ...topics].map((topic, i) => `${topic} takes place in week ${i + 1}`);
  await importFile(page, pdfFile('Roadmap.pdf', pages));
  await openDocument(page, 'Roadmap');
  await expect(page.getByText('Launch takes place in week 5')).toBeVisible();

  await page.getByRole('button', { name: 'Original', exact: true }).first().click();
  const isPainted = (pageNumber: number) =>
    page
      .locator('canvas')
      .nth(pageNumber - 1)
      .evaluate((canvas: HTMLCanvasElement) => {
        const { width, height } = canvas;
        if (width < 100) return false;
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
        return data.some((value, i) => i % 4 === 0 && data[i + 3]! > 0 && value < 128);
      });

  await expect(page.locator('canvas')).toHaveCount(pages.length);
  await expect.poll(() => isPainted(1)).toBe(true);

  await page.locator('canvas').last().scrollIntoViewIfNeeded();
  await expect.poll(() => isPainted(pages.length)).toBe(true);
  // Pages far from the viewport give their memory back.
  await expect
    .poll(() =>
      page
        .locator('canvas')
        .first()
        .evaluate((c: HTMLCanvasElement) => c.width),
    )
    .toBe(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
