import type { Page } from '@playwright/test';
import { markdownFile } from './support/files';
import { annotate, expect, importFile, openDocument, selectText, test } from './support/test';

const MIN_TOUCH_TARGET = 44;

test.skip(({ isMobile }) => !isMobile, 'Checks for touch devices only');

async function expectTouchFriendly(page: Page): Promise<void> {
  const report = await page.evaluate((min) => {
    const targets = document.querySelectorAll<HTMLElement>(
      'button, select, input:not([type="file"]), textarea, header a, nav a',
    );
    const small = Array.from(targets, (el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0)
      .filter(({ box }) => box.height < min || box.width < min)
      .map(({ el, box }) => {
        const name = el.getAttribute('aria-label') ?? el.textContent;
        return `${name}: ${Math.round(box.width)}x${Math.round(box.height)}`;
      });
    const { scrollWidth, clientWidth } = document.documentElement;
    return { small, overflow: scrollWidth - clientWidth };
  }, MIN_TOUCH_TARGET);
  expect(report).toEqual({ small: [], overflow: 0 });
}

test('fits small screens with comfortable touch targets', async ({ localPage: page }) => {
  await expectTouchFriendly(page);
  await page.getByRole('button', { name: 'Reading typography settings' }).click();
  await expectTouchFriendly(page);
  await page.getByRole('button', { name: 'Close dialog' }).click();

  await importFile(page, markdownFile('a.md', '# Field guide\n\nSelect a phrase on this page.'));
  await openDocument(page, 'Field guide');
  await expectTouchFriendly(page);

  await selectText(page, 'a phrase');
  await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
  await expectTouchFriendly(page);

  await annotate(page, 'a phrase', 'Short note');
  await page.locator('mark').click();
  await page.getByRole('button', { name: 'Edit annotation' }).click();
  await expectTouchFriendly(page);
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Edit document' }).click();
  await expect(page.locator('.cm-content')).toBeVisible();
  await expectTouchFriendly(page);
});

test('highlights with one tap', async ({ localPage: page }) => {
  await importFile(page, markdownFile('b.md', '# Quick marks\n\nTap a color to highlight.'));
  await openDocument(page, 'Quick marks');
  await selectText(page, 'a color');
  await page.getByRole('button', { name: 'Highlight Green' }).tap();
  await expect(page.locator('mark')).toHaveAttribute('data-color', 'green');
});
