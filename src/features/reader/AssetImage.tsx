import { useEffect, useState } from 'react';
import { resolveBlob } from '@/lib/sync/blobs';
import styles from './MarkdownSection.module.css';

interface AssetImageProps {
  assetKey: string;
  alt: string;
}

export function AssetImage({ assetKey, alt }: AssetImageProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [isMissing, setIsMissing] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setIsMissing(false);

    void resolveBlob(assetKey).then((blob) => {
      if (!active) return;
      if (!blob) {
        setIsMissing(true);
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [assetKey]);

  if (isMissing) {
    // Rendered through CSS so the notice never becomes part of the anchored text.
    return <span className={styles.missingImage} role="img" aria-label={alt || 'Missing image'} />;
  }
  return url ? <img src={url} alt={alt} /> : null;
}
