import type { Track } from '@workspace/api-client-react';

// Only hosts that send CORS headers can be decoded in the browser. Seed tracks point at full-length MP3s
// on a host that does not, so they are deliberately left out.
const MIXABLE_HOSTS = ['audio-ssl.itunes.apple.com'];

export const MAX_PREVIEW_BYTES = 12 * 1024 * 1024;

export function isMixable(track: Pick<Track, 'previewUrl'>): boolean {
  if (!track.previewUrl) return false;
  try {
    const url = new URL(track.previewUrl);
    return url.protocol === 'https:' && MIXABLE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}
