import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PluggableList } from 'unified';
import { AssetImage } from './AssetImage';
import styles from './MarkdownSection.module.css';

interface MarkdownSectionProps {
  sectionId: string;
  markdown: string;
  rehypePlugins?: PluggableList;
}

const ASSET_PREFIX = 'docshelf-asset://';
const REMARK_PLUGINS = [remarkGfm];
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith(ASSET_PREFIX) || trimmed.startsWith('#')) return trimmed;
  try {
    return SAFE_PROTOCOLS.has(new URL(trimmed, 'https://docshelf.local').protocol) ? trimmed : '';
  } catch {
    return '';
  }
}

const COMPONENTS: Components = {
  a({ href, children, node: _node, ...rest }) {
    const isExternal = /^(https?:)?\/\//i.test(href ?? '');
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
  // Remote images are dropped on purpose: opening a document must not contact third parties.
  img({ src, alt }) {
    if (typeof src !== 'string' || !src.startsWith(ASSET_PREFIX)) return null;
    return <AssetImage assetKey={src.slice(ASSET_PREFIX.length)} alt={alt ?? ''} />;
  },
};

export const MarkdownSection = memo(function MarkdownSection({
  sectionId,
  markdown,
  rehypePlugins,
}: MarkdownSectionProps) {
  return (
    <article className={styles.prose} data-section-id={sectionId}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={rehypePlugins}
        urlTransform={safeUrlTransform}
        components={COMPONENTS}
      >
        {markdown}
      </ReactMarkdown>
    </article>
  );
});
