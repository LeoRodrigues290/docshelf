import type { ConvertedSection } from './types';

const LARGE_DOC_THRESHOLD = 18_000;

export function splitMarkdownIntoSections(
  markdown: string,
  fallbackTitle: string,
): { title: string; sections: ConvertedSection[] } {
  const normalized = markdown.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return {
      title: fallbackTitle,
      sections: [{ title: fallbackTitle, markdown: '' }],
    };
  }

  const firstH1 = normalized.match(/^#\s+(.+)$/m);
  const title = firstH1?.[1]?.trim() || fallbackTitle;

  if (normalized.length < LARGE_DOC_THRESHOLD) {
    return {
      title,
      sections: [{ title, markdown: normalized }],
    };
  }

  const lines = normalized.split('\n');
  const sections: ConvertedSection[] = [];
  let currentTitle = title;
  let buffer: string[] = [];
  let inFence = false;

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body) {
      sections.push({ title: currentTitle, markdown: body });
    }
    buffer = [];
  };

  for (const line of lines) {
    if (/^(`{3,}|~{3,})/.test(line.trim())) {
      inFence = !inFence;
    }

    const headingMatch = !inFence ? line.match(/^(#{1,2})\s+(.+)$/) : null;
    if (headingMatch && buffer.length > 0) {
      flush();
      currentTitle = headingMatch[2]!.trim();
    } else if (headingMatch && sections.length === 0 && buffer.length === 0) {
      currentTitle = headingMatch[2]!.trim();
    }
    buffer.push(line);
  }
  flush();

  if (sections.length === 0) {
    return { title, sections: [{ title, markdown: normalized }] };
  }
  return { title, sections };
}
