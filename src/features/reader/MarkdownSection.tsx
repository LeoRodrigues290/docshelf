import { useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PluggableList } from 'unified';
import styles from './MarkdownSection.module.css';

interface MarkdownSectionProps {
  sectionId: string;
  markdown: string;
  assetUrls: Record<string, string>;
  rehypePlugins?: PluggableList;
}

const ASSET_PREFIX = 'docshelf-asset://';

function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith(ASSET_PREFIX)) return trimmed;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed, 'https://docshelf.local');
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

export function MarkdownSection({
  sectionId,
  markdown,
  assetUrls,
  rehypePlugins,
}: MarkdownSectionProps) {
  const components = useMemo<Components>(
    () => ({
      a({ href, children, ...rest }) {
        const isExternal = href?.startsWith('http://') || href?.startsWith('https://');
        return (
          <a
            href={href}
            {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            {...rest}
          >
            {children}
          </a>
        );
      },
      img({ src, alt, ...rest }) {
        if (!src) return null;
        if (src.startsWith(ASSET_PREFIX)) {
          const key = src.slice(ASSET_PREFIX.length);
          const resolved = assetUrls[key];
          if (!resolved) return null;
          return <img src={resolved} alt={alt ?? ''} loading="lazy" {...rest} />;
        }
        return null;
      },
    }),
    [assetUrls],
  );

  return (
    <article className={styles.prose} data-section-id={sectionId}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={rehypePlugins}
        urlTransform={safeUrlTransform}
        components={components}
      >
        {markdown}
      </ReactMarkdown>
    </article>
  );
}
