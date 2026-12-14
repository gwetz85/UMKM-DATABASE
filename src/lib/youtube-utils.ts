export interface ParsedYoutubeUrl {
  type: 'playlist' | 'video' | 'invalid';
  playlistId?: string;
  videoId?: string;
  normalizedUrl?: string;
}

const PLAYLIST_ID_REGEX = /^[a-zA-Z0-9_-]{10,128}$/;
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Parse a YouTube playlist or video URL (or raw playlist ID) into structured identifiers.
 * Prioritizes `list` parameter when both `v` and `list` exist so watch?v=...&list=PL... loads as a playlist.
 */
export function parseYoutubeUrl(rawInput: string): ParsedYoutubeUrl {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return { type: 'invalid' };

  // Support pasting a raw playlist ID directly (e.g. PL..., OLAK5uy_..., UU..., RD...)
  if (!trimmed.includes('/') && !trimmed.includes('.') && PLAYLIST_ID_REGEX.test(trimmed)) {
    if (/^(PL|UU|FL|LP|RD|OLAK|LL)[a-zA-Z0-9_-]+$/.test(trimmed)) {
      return {
        type: 'playlist',
        playlistId: trimmed,
        normalizedUrl: `https://www.youtube.com/playlist?list=${trimmed}`,
      };
    }
    if (VIDEO_ID_REGEX.test(trimmed)) {
      return {
        type: 'video',
        videoId: trimmed,
        normalizedUrl: `https://www.youtube.com/watch?v=${trimmed}`,
      };
    }
  }

  let urlToParse = trimmed;
  if (!/^https?:\/\//i.test(urlToParse)) {
    urlToParse = `https://${urlToParse}`;
  }

  try {
    const parsed = new URL(urlToParse);
    const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

    const isYoutubeHost =
      hostname === 'youtube.com' ||
      hostname === 'music.youtube.com' ||
      hostname === 'youtu.be' ||
      hostname === 'youtube-nocookie.com';

    if (!isYoutubeHost) {
      return { type: 'invalid' };
    }

    const listParam = parsed.searchParams.get('list')?.trim();
    const vParam = parsed.searchParams.get('v')?.trim();

    let extractedVideoId = vParam && VIDEO_ID_REGEX.test(vParam) ? vParam : undefined;
    if (!extractedVideoId && hostname === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      if (seg && VIDEO_ID_REGEX.test(seg)) {
        extractedVideoId = seg;
      }
    }
    if (!extractedVideoId && parsed.pathname.startsWith('/shorts/')) {
      const seg = parsed.pathname.split('/').filter(Boolean)[1];
      if (seg && VIDEO_ID_REGEX.test(seg)) {
        extractedVideoId = seg;
      }
    }
    if (!extractedVideoId && parsed.pathname.startsWith('/embed/')) {
      const seg = parsed.pathname.split('/').filter(Boolean)[1];
      if (seg && seg !== 'videoseries' && VIDEO_ID_REGEX.test(seg)) {
        extractedVideoId = seg;
      }
    }

    if (listParam && PLAYLIST_ID_REGEX.test(listParam)) {
      return {
        type: 'playlist',
        playlistId: listParam,
        videoId: extractedVideoId,
        normalizedUrl: `https://www.youtube.com/playlist?list=${listParam}`,
      };
    }

    if (extractedVideoId) {
      return {
        type: 'video',
        videoId: extractedVideoId,
        normalizedUrl: `https://www.youtube.com/watch?v=${extractedVideoId}`,
      };
    }

    return { type: 'invalid' };
  } catch {
    return { type: 'invalid' };
  }
}

export function getYoutubeThumbnail(videoId?: string): string {
  if (!videoId) return '';
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}
