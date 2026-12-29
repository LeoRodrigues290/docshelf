import DOMPurify from 'dompurify';
import TurndownService from 'turndown';
// @ts-expect-error turndown-plugin-gfm ships without type declarations
import { gfm } from 'turndown-plugin-gfm';

let cachedService: TurndownService | null = null;

function getTurndown(): TurndownService {
  if (cachedService) return cachedService;
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
  });
  td.use(gfm);
  td.addRule('stripDangerousLinks', {
    filter(node) {
      if (node.nodeName !== 'A') return false;
      const href = (node.getAttribute('href') ?? '').trim().toLowerCase();
      return (
        href.startsWith('javascript:') ||
        href.startsWith('vbscript:') ||
        href.startsWith('data:')
      );
    },
    replacement(content) {
      return content;
    },
  });
  cachedService = td;
  return td;
}

export function sanitizeAndConvertHtml(html: string): string {
  const clean = DOMPurify.sanitize(html, {
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|docshelf-asset):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
  return getTurndown().turndown(clean).replace(/\n{3,}/g, '\n\n').trim();
}
