import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { splitMarkdownIntoSections, splitOversizedSections } from './sectionSplitter';
import { sanitizeAndConvertHtml } from './htmlToMarkdown';
import { convertEpubFile, resolveZipPath } from './convertEpub';
import { buildMarkdownFromPdfPages } from './convertPdf';
import { convertMarkdownFile } from './convertMarkdown';

describe('document converters', () => {
  it('splits large markdown documents by top-level headings', () => {
    const bodyA = 'A '.repeat(10_000);
    const bodyB = 'B '.repeat(10_000);
    const md = `# Intro\n\n${bodyA}\n\n## Second\n\n${bodyB}`;
    const res = splitMarkdownIntoSections(md, 'Fallback');
    expect(res.title).toBe('Intro');
    expect(res.sections).toHaveLength(2);
    expect(res.sections[0]!.title).toBe('Intro');
    expect(res.sections[1]!.title).toBe('Second');
  });

  it('sanitizes XSS vectors and preserves GFM tables when converting HTML to Markdown', () => {
    const html = `
      <h1>Report</h1>
      <script>alert("xss")</script>
      <p><a href="javascript:alert(1)">Click</a> and <img src="x" onerror="alert(2)" /></p>
      <table>
        <thead><tr><th>Key</th><th>Value</th></tr></thead>
        <tbody><tr><td>A</td><td>1</td></tr></tbody>
      </table>
    `;
    const md = sanitizeAndConvertHtml(html);
    expect(md).toContain('# Report');
    expect(md).not.toContain('<script');
    expect(md).not.toContain('javascript:');
    expect(md).not.toContain('onerror');
    expect(md).toContain('| Key | Value |');
  });

  it('converts markdown files directly', async () => {
    const file = new File(['# Notes\n\nParagraph text.'], 'notes.md', { type: 'text/markdown' });
    const res = await convertMarkdownFile(file);
    expect(res.title).toBe('Notes');
    expect(res.sourceType).toBe('md');
    expect(res.sections[0]!.markdown).toContain('Paragraph text.');
  });

  it('rejects zip path traversal in EPUB paths', () => {
    expect(resolveZipPath('OEBPS/text', '../images/fig1.png')).toBe('OEBPS/images/fig1.png');
    expect(resolveZipPath('OEBPS', '../../etc/passwd')).toBeNull();
  });

  it('extracts chapters and title from a valid EPUB archive', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?>
      <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
        <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
      </container>`,
    );
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0"?>
      <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Sample Book</dc:title></metadata>
        <manifest><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest>
        <spine><itemref idref="ch1"/></spine>
      </package>`,
    );
    zip.file(
      'OEBPS/ch1.xhtml',
      `<html><body><h1>Chapter One</h1><p>Hello from EPUB.</p><script>evil()</script></body></html>`,
    );

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const file = new File([bytes.slice()], 'sample.epub', { type: 'application/epub+zip' });
    const res = await convertEpubFile(file, 'doc-1');

    expect(res.title).toBe('Sample Book');
    expect(res.sections).toHaveLength(1);
    expect(res.sections[0]!.title).toBe('Chapter One');
    expect(res.sections[0]!.markdown).toContain('Hello from EPUB.');
    expect(res.sections[0]!.markdown).not.toContain('evil()');
  });

  it('reconstructs paragraphs, de-hyphenates, strips repeated headers, and detects scanned PDFs', () => {
    const pages = [1, 2, 3, 4].map((n) => ({
      pageNumber: n,
      lines: [
        { text: 'Running Header', fontSize: 9, y: 780 },
        ...(n === 1 ? [{ text: 'Introduction', fontSize: 22, y: 740 }] : []),
        { text: 'This is a hyphen-', fontSize: 12, y: 700 },
        { text: 'ated sentence on page ' + n + '.', fontSize: 12, y: 686 },
        { text: String(n), fontSize: 9, y: 40 },
      ],
    }));

    const parsed = buildMarkdownFromPdfPages(pages, 'Fallback');
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.sections[0]!.markdown).toContain('# Introduction');
    expect(parsed.sections[0]!.markdown).toContain('hyphenated sentence');
    expect(parsed.sections[0]!.markdown).not.toContain('Running Header');

    const scanned = buildMarkdownFromPdfPages(
      [
        { pageNumber: 1, lines: [] },
        { pageNumber: 2, lines: [{ text: '2', fontSize: 10, y: 20 }] },
      ],
      'Scanned Doc',
    );
    expect(scanned.warnings.length).toBeGreaterThan(0);
    expect(scanned.sections[0]!.markdown).toContain('Original');
  });

  it('splits oversized sections between paragraphs without losing text or breaking code', () => {
    const paragraph = 'word '.repeat(20).trim();
    const code = `\`\`\`\n${'const a = 1;\n\n'.repeat(12)}\`\`\``;
    const markdown = [paragraph, paragraph, code, paragraph, 'x'.repeat(900)].join('\n\n');
    const parts = splitOversizedSections([{ title: 'Long', markdown }], 150);

    expect(parts.length).toBeGreaterThan(2);
    expect(parts.slice(0, 2).map((p) => p.title)).toEqual(['Long', 'Long (2)']);
    expect(parts.every((p) => p.markdown.length <= 300)).toBe(true);
    expect(parts.some((p) => p.markdown.includes(code))).toBe(true);
    const compact = (text: string) => text.replace(/\s/g, '');
    expect(compact(parts.map((p) => p.markdown).join(''))).toBe(compact(markdown));
  });
});
