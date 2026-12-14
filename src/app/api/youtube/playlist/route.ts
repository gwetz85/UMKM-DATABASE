import { NextRequest, NextResponse } from 'next/server';
import { parseYoutubeUrl, getYoutubeThumbnail } from '@/lib/youtube-utils';
import type { YoutubeTrack } from '@/types/music-backsound';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function extractTextFromRuns(field: any): string {
  if (!field) return '';
  if (typeof field === 'string') return field;
  if (typeof field.simpleText === 'string') return field.simpleText;
  if (Array.isArray(field.runs)) {
    return field.runs.map((r: any) => r?.text || '').join('');
  }
  return '';
}

function extractJsonObjectAfterMarker(html: string, marker: string): any | null {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;

  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function collectTracksFromInitialData(data: any): {
  title?: string;
  author?: string;
  tracks: YoutubeTrack[];
} {
  const tracks: YoutubeTrack[] = [];
  const seen = new Set<string>();

  const title =
    data?.metadata?.playlistMetadataRenderer?.title ||
    extractTextFromRuns(data?.header?.playlistHeaderRenderer?.title) ||
    undefined;

  const author =
    extractTextFromRuns(data?.header?.playlistHeaderRenderer?.ownerText) ||
    undefined;

  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return;

    const renderer = node.playlistVideoRenderer || node.playlistPanelVideoRenderer;
    if (renderer && renderer.videoId && !seen.has(renderer.videoId)) {
      const videoId = String(renderer.videoId);
      const trackTitle = extractTextFromRuns(renderer.title);
      if (trackTitle) {
        seen.add(videoId);
        const durationSeconds = Number(renderer.lengthSeconds || 0) || undefined;
        const durationText = extractTextFromRuns(renderer.lengthText) || undefined;
        const trackAuthor =
          extractTextFromRuns(renderer.shortBylineText) ||
          extractTextFromRuns(renderer.longBylineText) ||
          undefined;

        tracks.push({
          videoId,
          title: trackTitle,
          author: trackAuthor,
          duration: durationSeconds,
          durationText,
          thumbnail: getYoutubeThumbnail(videoId),
        });
      }
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) walk(item);
    } else {
      for (const val of Object.values(node)) walk(val);
    }
  };

  walk(data);
  return { title, author, tracks };
}

async function fetchPlaylistFromRss(playlistId: string): Promise<{
  title?: string;
  author?: string;
  tracks: YoutubeTrack[];
}> {
  try {
    const res = await fetch(
      `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`,
      {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return { tracks: [] };
    const xml = await res.text();

    // Extract feed-level title and author before first <entry>
    const beforeFirstEntry = xml.split('<entry>')[0] || xml;
    const feedTitleMatch = beforeFirstEntry.match(/<title>([\s\S]*?)<\/title>/);
    const feedAuthorMatch = beforeFirstEntry.match(/<author>\s*<name>([\s\S]*?)<\/name>/);

    const tracks: YoutubeTrack[] = [];
    const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
    let match: RegExpExecArray | null;

    while ((match = entryRegex.exec(xml)) !== null) {
      const entry = match[1];
      const vidMatch = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
      const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
      const authorMatch = entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/);

      if (vidMatch?.[1]) {
        const videoId = vidMatch[1].trim();
        tracks.push({
          videoId,
          title: decodeXmlEntities((titleMatch?.[1] || `Video ${videoId}`).trim()),
          author: authorMatch?.[1] ? decodeXmlEntities(authorMatch[1].trim()) : undefined,
          thumbnail: getYoutubeThumbnail(videoId),
        });
      }
    }

    return {
      title: feedTitleMatch?.[1] ? decodeXmlEntities(feedTitleMatch[1].trim()) : undefined,
      author: feedAuthorMatch?.[1] ? decodeXmlEntities(feedAuthorMatch[1].trim()) : undefined,
      tracks,
    };
  } catch {
    return { tracks: [] };
  }
}

async function fetchOembed(targetUrl: string): Promise<{
  title?: string;
  author?: string;
  thumbnail?: string;
} | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`,
      {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: data?.title || undefined,
      author: data?.author_name || undefined,
      thumbnail: data?.thumbnail_url || undefined,
    };
  } catch {
    return null;
  }
}

async function resolveYoutubePlaylist(rawUrl: string) {
  const parsed = parseYoutubeUrl(rawUrl);

  if (parsed.type === 'invalid') {
    return {
      ok: false as const,
      status: 400,
      error:
        'Link YouTube tidak valid. Masukkan link Playlist YouTube (contoh: https://www.youtube.com/playlist?list=PL...) atau link video YouTube.',
    };
  }

  if (parsed.type === 'video' && parsed.videoId) {
    const oembed = await fetchOembed(parsed.normalizedUrl!);
    const track: YoutubeTrack = {
      videoId: parsed.videoId,
      title: oembed?.title || `Video YouTube (${parsed.videoId})`,
      author: oembed?.author,
      thumbnail: oembed?.thumbnail || getYoutubeThumbnail(parsed.videoId),
    };

    return {
      ok: true as const,
      data: {
        playlistId: parsed.videoId,
        isSingleVideo: true,
        url: parsed.normalizedUrl!,
        title: track.title,
        author: track.author || 'YouTube',
        thumbnail: track.thumbnail,
        tracks: [track],
      },
    };
  }

  const playlistId = parsed.playlistId!;
  const playlistUrl = `https://www.youtube.com/playlist?list=${playlistId}`;

  // Run HTML scrape, RSS feed, and oEmbed in parallel for best reliability
  const [htmlResult, rssResult, oembedResult] = await Promise.all([
    (async () => {
      try {
        const res = await fetch(playlistUrl, {
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
          },
          signal: AbortSignal.timeout(9000),
        });
        if (!res.ok) return { tracks: [] as YoutubeTrack[] };
        const html = await res.text();
        const initialData =
          extractJsonObjectAfterMarker(html, 'var ytInitialData =') ||
          extractJsonObjectAfterMarker(html, 'window["ytInitialData"] =');
        if (!initialData) return { tracks: [] as YoutubeTrack[] };
        return collectTracksFromInitialData(initialData);
      } catch {
        return { tracks: [] as YoutubeTrack[] };
      }
    })(),
    fetchPlaylistFromRss(playlistId),
    fetchOembed(playlistUrl),
  ]);

  // Prefer the track source with more items, and merge missing metadata
  let tracks: YoutubeTrack[] =
    htmlResult.tracks.length >= rssResult.tracks.length
      ? htmlResult.tracks
      : rssResult.tracks;

  // If still empty (e.g. YouTube Mix RD... playlist) and videoId was in URL, include seed video
  if (tracks.length === 0 && parsed.videoId) {
    const seedOembed = await fetchOembed(`https://www.youtube.com/watch?v=${parsed.videoId}`);
    tracks = [
      {
        videoId: parsed.videoId,
        title: seedOembed?.title || `Lagu Pembuka (${parsed.videoId})`,
        author: seedOembed?.author,
        thumbnail: seedOembed?.thumbnail || getYoutubeThumbnail(parsed.videoId),
      },
    ];
  }

  const title =
    htmlResult.title ||
    rssResult.title ||
    oembedResult?.title ||
    `Playlist YouTube (${playlistId.slice(0, 12)})`;

  const author =
    htmlResult.author || rssResult.author || oembedResult?.author || 'YouTube Playlist';

  const thumbnail =
    oembedResult?.thumbnail ||
    tracks[0]?.thumbnail ||
    (parsed.videoId ? getYoutubeThumbnail(parsed.videoId) : undefined);

  if (!oembedResult && tracks.length === 0 && !htmlResult.title && !rssResult.title) {
    return {
      ok: false as const,
      status: 404,
      error:
        'Playlist YouTube tidak ditemukan atau bersifat Privat. Pastikan visibilitas playlist diatur ke Publik atau Tidak Publik (Unlisted).',
    };
  }

  return {
    ok: true as const,
    data: {
      playlistId,
      isSingleVideo: false,
      url: parsed.normalizedUrl!,
      title,
      author,
      thumbnail,
      tracks: tracks.slice(0, 100),
    },
  };
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get('url') || '';
  const result = await resolveYoutubePlaylist(url);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ success: true, ...result.data });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const url = typeof body?.url === 'string' ? body.url : '';
    const result = await resolveYoutubePlaylist(url);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ success: true, ...result.data });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Gagal memproses permintaan playlist YouTube' },
      { status: 500 }
    );
  }
}
