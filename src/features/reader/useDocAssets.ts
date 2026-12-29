import { useEffect, useState } from 'react';
import { listDocAssets } from '@/lib/db/repositories';

export function useDocAssets(docId: string | undefined): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!docId) return;
    let active = true;
    const created: string[] = [];

    void listDocAssets(docId).then((assets) => {
      if (!active) return;
      const map: Record<string, string> = {};
      for (const asset of assets) {
        const objectUrl = URL.createObjectURL(asset.blob);
        created.push(objectUrl);
        map[asset.key] = objectUrl;
      }
      setUrls(map);
    });

    return () => {
      active = false;
      for (const url of created) {
        URL.revokeObjectURL(url);
      }
    };
  }, [docId]);

  return urls;
}
