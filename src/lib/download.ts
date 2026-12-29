const REVOKE_DELAY_MS = 10_000;

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Safari reads the URL after the click handler returns.
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export function downloadMarkdown(sections: string[], title: string): void {
  const content = sections.join('\n\n---\n\n');
  downloadBlob(new Blob([content], { type: 'text/markdown;charset=utf-8' }), `${title}.md`);
}
