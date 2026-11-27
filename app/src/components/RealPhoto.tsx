import { Image } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';
import type { ImageStyle, StyleProp } from 'react-native';
import { REAL_PHOTOS } from '@/lib/realPhotos';
import { commonsFileNameFromUrl, photoUrlsFor } from '@/lib/wikimedia';

/**
 * Where a real photo can come from, best first: the copy shipped in the app (key places), then
 * Wikimedia's file server (resized, then original), or the photo's own link for other photos.
 */
export function photoSources(url: string): (number | { uri: string })[] {
  const file = commonsFileNameFromUrl(url);
  const shipped = file ? REAL_PHOTOS[file] : undefined;
  return [...(shipped ? [shipped.image] : []), ...photoUrlsFor(url).map((uri) => ({ uri }))];
}

/**
 * A real photo of a place. If one source fails to load (blocked, offline, removed) it tries the next;
 * when none works it calls `onFailed`, so the caller can show the sample photo instead of a blank box.
 */
export function RealPhoto({
  url,
  style,
  onFailed,
  accessibilityLabel,
}: {
  url: string;
  style: StyleProp<ImageStyle>;
  onFailed?: () => void;
  accessibilityLabel?: string;
}) {
  const sources = useMemo(() => photoSources(url), [url]);
  // How far down the list we are for this link; a different link starts again from the first source.
  const [tried, setTried] = useState<{ url: string; index: number }>({ url, index: 0 });
  const index = tried.url === url ? tried.index : 0;
  const done = index >= sources.length;
  useEffect(() => {
    if (done) onFailed?.();
    // Only when the last source has failed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);
  if (done) return null;
  return (
    <Image
      source={sources[index]}
      style={style}
      contentFit="cover"
      transition={250}
      onError={() => setTried((t) => ({ url, index: (t.url === url ? t.index : 0) + 1 }))}
      accessibilityIgnoresInvertColors
      accessibilityLabel={accessibilityLabel}
      testID={`real-photo-${index}`}
    />
  );
}
