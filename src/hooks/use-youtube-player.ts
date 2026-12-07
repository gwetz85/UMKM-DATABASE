'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<any> | null = null;

export function loadYouTubeIframeApi(): Promise<any> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window is not available'));
  }

  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }

  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise((resolve, reject) => {
    const existingReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof existingReady === 'function') {
        try {
          existingReady();
        } catch {
          // ignore
        }
      }
      resolve(window.YT);
    };

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Gagal memuat YouTube IFrame API'));
      };
      document.head.appendChild(tag);
    }

    // Safety poll in case API was already loaded right before hook attached
    const checkInterval = setInterval(() => {
      if (window.YT && window.YT.Player) {
        clearInterval(checkInterval);
        resolve(window.YT);
      }
    }, 150);

    setTimeout(() => {
      clearInterval(checkInterval);
      if (!window.YT || !window.YT.Player) {
        ytApiPromise = null;
        reject(new Error('Timeout memuat YouTube Player'));
      }
    }, 15000);
  });

  return ytApiPromise;
}

export interface LoadYoutubePlaylistOptions {
  isSingleVideo?: boolean;
  startIndex?: number;
  autoplay?: boolean;
  loop?: boolean;
  fallbackVideoIds?: string[];
}

export interface UseYoutubePlayerOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  enabled?: boolean;
  volume?: number;
  muted?: boolean;
  onTrackEnded?: () => void;
  onStateChanged?: (isPlaying: boolean) => void;
}

export function useYoutubePlayer({
  containerRef,
  enabled = true,
  volume = 50,
  muted = false,
  onStateChanged,
}: UseYoutubePlayerOptions) {
  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isAutoplayBlocked, setIsAutoplayBlocked] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [currentVideoId, setCurrentVideoId] = useState<string | null>(null);
  const [currentTitle, setCurrentTitle] = useState<string | null>(null);
  const [currentAuthor, setCurrentAuthor] = useState<string | null>(null);
  const [playlistVideoIds, setPlaylistVideoIds] = useState<string[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const playerRef = useRef<any>(null);
  const isReadyRef = useRef(false);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const onStateChangedRef = useRef(onStateChanged);
  const pendingLoadRef = useRef<{ id: string; opts: LoadYoutubePlaylistOptions } | null>(null);
  const currentOptsRef = useRef<LoadYoutubePlaylistOptions>({});
  const consecutiveErrorsRef = useRef(0);
  const autoplayCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wantAutoplayRef = useRef(false);

  volumeRef.current = volume;
  mutedRef.current = muted;
  onStateChangedRef.current = onStateChanged;

  const syncMetadataFromPlayer = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const data = typeof p.getVideoData === 'function' ? p.getVideoData() : null;
      if (data) {
        if (data.video_id) setCurrentVideoId(data.video_id);
        if (data.title) setCurrentTitle(data.title);
        if (data.author) setCurrentAuthor(data.author);
      }
      if (typeof p.getPlaylistIndex === 'function') {
        const idx = p.getPlaylistIndex();
        if (typeof idx === 'number' && idx >= 0) {
          setCurrentIndex(idx);
        }
      }
      if (typeof p.getPlaylist === 'function') {
        const list = p.getPlaylist();
        if (Array.isArray(list) && list.length > 0) {
          setPlaylistVideoIds(list);
        }
      }
      if (typeof p.getDuration === 'function') {
        const dur = Number(p.getDuration() || 0);
        if (dur > 0) setDuration(Math.round(dur));
      }
      if (typeof p.getCurrentTime === 'function') {
        const ct = Number(p.getCurrentTime() || 0);
        setCurrentTime(Math.round(ct));
      }
    } catch {
      // ignore transient YT player state errors
    }
  }, []);

  const executeLoad = useCallback((id: string, opts: LoadYoutubePlaylistOptions) => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) {
      pendingLoadRef.current = { id, opts };
      return;
    }

    if (autoplayCheckTimerRef.current) {
      clearTimeout(autoplayCheckTimerRef.current);
      autoplayCheckTimerRef.current = null;
    }

    currentOptsRef.current = opts;
    consecutiveErrorsRef.current = 0;
    setErrorMessage(null);
    wantAutoplayRef.current = !!opts.autoplay;

    const startIndex = Math.max(0, opts.startIndex ?? 0);
    const loop = opts.loop !== false;

    try {
      if (typeof p.setLoop === 'function') {
        p.setLoop(loop);
      }
      if (typeof p.setVolume === 'function') {
        p.setVolume(Math.max(0, Math.min(100, volumeRef.current)));
      }
      if (mutedRef.current && typeof p.mute === 'function') {
        p.mute();
      } else if (!mutedRef.current && typeof p.unMute === 'function') {
        p.unMute();
      }

      if (opts.isSingleVideo) {
        if (opts.autoplay) {
          p.loadVideoById({ videoId: id });
        } else {
          p.cueVideoById({ videoId: id });
        }
        setPlaylistVideoIds([id]);
        setCurrentIndex(0);
        setCurrentVideoId(id);
      } else {
        const listPayload = {
          list: id,
          listType: 'playlist',
          index: startIndex,
        };
        if (opts.autoplay) {
          p.loadPlaylist(listPayload);
        } else {
          p.cuePlaylist(listPayload);
        }
        setCurrentIndex(startIndex);
      }

      if (opts.autoplay) {
        autoplayCheckTimerRef.current = setTimeout(() => {
          try {
            const state = p.getPlayerState?.();
            // 1 = PLAYING, 3 = BUFFERING
            if (state !== 1 && state !== 3 && wantAutoplayRef.current) {
              setIsAutoplayBlocked(true);
            }
          } catch {
            // ignore
          }
        }, 2200);
      }
    } catch (err) {
      console.error('YouTube load error:', err);
    }
  }, []);

  // Initialize YT Player when enabled & container mounted
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const container = containerRef.current;
    if (!container) return;

    let destroyed = false;

    const init = async () => {
      try {
        const YT = await loadYouTubeIframeApi();
        if (destroyed || !containerRef.current) return;

        // Create an inner mount node so YT.Player replacing it with <iframe> won't break React DOM
        containerRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        containerRef.current.appendChild(mountNode);

        const player = new YT.Player(mountNode, {
          width: '240',
          height: '135',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            enablejsapi: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (event: any) => {
              if (destroyed) return;
              isReadyRef.current = true;
              setIsReady(true);
              try {
                event.target.setVolume(Math.max(0, Math.min(100, volumeRef.current)));
                if (mutedRef.current) event.target.mute();
                else event.target.unMute();
              } catch {
                // ignore
              }
              if (pendingLoadRef.current) {
                const pending = pendingLoadRef.current;
                pendingLoadRef.current = null;
                executeLoad(pending.id, pending.opts);
              }
            },
            onStateChange: (event: any) => {
              if (destroyed) return;
              const state = event.data;
              // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
              if (state === 1) {
                consecutiveErrorsRef.current = 0;
                setErrorMessage(null);
                setIsPlaying(true);
                setIsBuffering(false);
                setIsAutoplayBlocked(false);
                onStateChangedRef.current?.(true);
                syncMetadataFromPlayer();
              } else if (state === 3) {
                setIsBuffering(true);
                syncMetadataFromPlayer();
              } else if (state === 2) {
                setIsPlaying(false);
                setIsBuffering(false);
                wantAutoplayRef.current = false;
                onStateChangedRef.current?.(false);
                syncMetadataFromPlayer();
              } else if (state === 5) {
                setIsPlaying(false);
                setIsBuffering(false);
                syncMetadataFromPlayer();
              } else if (state === 0) {
                setIsBuffering(false);
                // If single video and loop is enabled, replay it
                if (currentOptsRef.current.isSingleVideo && currentOptsRef.current.loop !== false) {
                  try {
                    event.target.seekTo(0);
                    event.target.playVideo();
                  } catch {
                    // ignore
                  }
                } else {
                  setIsPlaying(false);
                  onStateChangedRef.current?.(false);
                }
              }
            },
            onError: (event: any) => {
              if (destroyed) return;
              const code = event?.data;
              console.warn('YouTube player error code:', code);
              setIsBuffering(false);
              consecutiveErrorsRef.current += 1;

              const p = playerRef.current;
              const total =
                (typeof p?.getPlaylist === 'function' ? p.getPlaylist()?.length : 0) ||
                currentOptsRef.current.fallbackVideoIds?.length ||
                1;

              // 100 = not found/private, 101/150 = embed disabled by owner
              if (!currentOptsRef.current.isSingleVideo && consecutiveErrorsRef.current < Math.min(total, 8)) {
                setTimeout(() => {
                  try {
                    p?.nextVideo?.();
                  } catch {
                    // ignore
                  }
                }, 400);
              } else {
                setIsPlaying(false);
                onStateChangedRef.current?.(false);
                setErrorMessage(
                  code === 101 || code === 150
                    ? 'Video YouTube ini dibatasi oleh pemiliknya untuk diputar di luar YouTube.'
                    : 'Video atau playlist YouTube tidak dapat diputar (privat atau tidak tersedia).'
                );
              }
            },
          },
        });

        playerRef.current = player;
      } catch (err: any) {
        if (!destroyed) {
          setErrorMessage(err?.message || 'Gagal menginisialisasi pemutar YouTube');
        }
      }
    };

    init();

    return () => {
      destroyed = true;
      isReadyRef.current = false;
      setIsReady(false);
      setIsPlaying(false);
      if (autoplayCheckTimerRef.current) {
        clearTimeout(autoplayCheckTimerRef.current);
      }
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [enabled, containerRef, executeLoad, syncMetadataFromPlayer]);

  // Sync volume & mute in real time
  useEffect(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    try {
      if (typeof p.setVolume === 'function') {
        p.setVolume(Math.max(0, Math.min(100, volume)));
      }
      if (muted && typeof p.mute === 'function') {
        p.mute();
      } else if (!muted && typeof p.unMute === 'function') {
        p.unMute();
      }
    } catch {
      // ignore
    }
  }, [volume, muted, isReady]);

  // Progress timer while playing
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      syncMetadataFromPlayer();
    }, 800);
    return () => clearInterval(timer);
  }, [isPlaying, syncMetadataFromPlayer]);

  // Unlock autoplay on first user interaction if blocked
  useEffect(() => {
    if (!isAutoplayBlocked) return;
    const unlock = () => {
      const p = playerRef.current;
      if (p && typeof p.playVideo === 'function') {
        try {
          p.playVideo();
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('click', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('touchstart', unlock, { once: true });
    return () => {
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
  }, [isAutoplayBlocked]);

  const loadPlaylist = useCallback(
    (id: string, opts: LoadYoutubePlaylistOptions = {}) => {
      executeLoad(id, opts);
    },
    [executeLoad]
  );

  const play = useCallback(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    wantAutoplayRef.current = true;
    try {
      p.playVideo();
    } catch {
      // ignore
    }
  }, []);

  const pause = useCallback(() => {
    const p = playerRef.current;
    wantAutoplayRef.current = false;
    setIsAutoplayBlocked(false);
    if (!p || !isReadyRef.current) return;
    try {
      p.pauseVideo();
    } catch {
      // ignore
    }
  }, []);

  const stop = useCallback(() => {
    const p = playerRef.current;
    wantAutoplayRef.current = false;
    setIsAutoplayBlocked(false);
    setIsPlaying(false);
    if (!p || !isReadyRef.current) return;
    try {
      p.stopVideo();
    } catch {
      // ignore
    }
  }, []);

  const playAt = useCallback((index: number, fallbackVideoId?: string) => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    wantAutoplayRef.current = true;
    setErrorMessage(null);
    try {
      const ytList = typeof p.getPlaylist === 'function' ? p.getPlaylist() : null;
      if (Array.isArray(ytList) && index >= 0 && index < ytList.length) {
        p.playVideoAt(index);
        setCurrentIndex(index);
      } else if (fallbackVideoId) {
        p.loadVideoById({ videoId: fallbackVideoId });
        setCurrentIndex(index);
        setCurrentVideoId(fallbackVideoId);
      } else {
        p.playVideoAt(index);
        setCurrentIndex(index);
      }
    } catch (err) {
      console.error('YouTube playAt error:', err);
    }
  }, []);

  const next = useCallback(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    setErrorMessage(null);
    try {
      p.nextVideo();
    } catch {
      // ignore
    }
  }, []);

  const prev = useCallback(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;
    setErrorMessage(null);
    try {
      p.previousVideo();
    } catch {
      // ignore
    }
  }, []);

  const setLoop = useCallback((loop: boolean) => {
    const p = playerRef.current;
    currentOptsRef.current.loop = loop;
    if (!p || !isReadyRef.current) return;
    try {
      p.setLoop(loop);
    } catch {
      // ignore
    }
  }, []);

  return {
    isReady,
    isPlaying,
    isBuffering,
    isAutoplayBlocked,
    currentIndex,
    currentVideoId,
    currentTitle,
    currentAuthor,
    playlistVideoIds,
    currentTime,
    duration,
    errorMessage,
    loadPlaylist,
    play,
    pause,
    stop,
    playAt,
    next,
    prev,
    setLoop,
  };
}
