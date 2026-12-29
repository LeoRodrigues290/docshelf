import { test as base, expect, type Page } from '@playwright/test';
import type { UploadFile } from './files';

/** Fails the test on console errors, uncaught exceptions or requests to other origins. */
export function watchForProblems(page: Page, baseURL: string): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`exception: ${error.message}`));
  page.on('request', (request) => {
    const url = new URL(request.url());
    const isLocal = url.origin === new URL(baseURL).origin || /^(blob|data):$/.test(url.protocol);
    if (!isLocal) problems.push(`external request: ${request.url()}`);
  });
  return problems;
}

/** `localPage` runs without the sync backend, the way the app behaves on a static host. */
export const test = base.extend<{ localPage: Page }>({
  serviceWorkers: 'block',
  localPage: async ({ page, baseURL }, provide) => {
    const problems = watchForProblems(page, baseURL!);
    await page.route('**/api/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    );
    await page.goto('/');
    await provide(page);
    expect(problems).toEqual([]);
  },
});

export { expect };

export async function importFile(page: Page, file: UploadFile): Promise<void> {
  await page.locator('input[type="file"][accept*=".md"]').setInputFiles(file);
  await expect(page.getByText('Imported 1 of 1 file')).toBeVisible();
}

export async function openDocument(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: title }).first().click();
  await expect(page.getByRole('heading', { name: title }).first()).toBeVisible();
}

export async function selectText(page: Page, text: string): Promise<void> {
  await page.locator('article').evaluate((article, target) => {
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const start = node.textContent?.indexOf(target) ?? -1;
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + target.length);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      return;
    }
    throw new Error(`Text not found: ${target}`);
  }, text);
}

export async function annotate(page: Page, text: string, note: string): Promise<void> {
  await selectText(page, text);
  await page.getByRole('button', { name: /^Annotate/ }).click();
  const composer = page.getByRole('dialog', { name: /new annotation/i });
  await composer.getByRole('textbox').fill(note);
  await composer.getByRole('button', { name: 'Save' }).click();
  await expect(composer).toBeHidden();
  await expect(page.locator('mark', { hasText: text })).toBeVisible();
}
