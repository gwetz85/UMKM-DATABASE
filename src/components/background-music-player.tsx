'use client';

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { useUser, useDatabase, useMemoFirebase, useObject } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { useYoutubePlayer } from '@/hooks/use-youtube-player';
import { ref, get } from 'firebase/database';
import {
  BacksoundConfig,
  BacksoundSong,
  MusicSourceType,
  YoutubePlaylist,
  YoutubeTrack,
} from '@/types/music-backsound';
import { chunksToBlobUrl, audioBlobUrlCache, formatDuration } from '@/lib/music-service';
import { getYoutubeThumbnail } from '@/lib/youtube-utils';
import {
  Disc3,
  Volume2,
  VolumeX,
  Volume1,
  Play,
  Pause,
  ChevronDown,
  Music2,
  Settings2,
  ExternalLink,
  Youtube,
  FileAudio,
  SkipBack,
  SkipForward,
  ListMusic,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Slider } from '@/components/ui/slider';

const LS_SOURCE_KEY = 'simpu:music-source-pref';
const LS_PLAYLIST_KEY = 'simpu:music-playlist-pref';
const LS_SONG_KEY = 'simpu:music-song-pref';

export function BackgroundMusicPlayer() {
  const pathname = usePathname();
  const { user } = useUser();
  const { isAdmin } = useAdmin();
  const database = useDatabase();

  // Playback & UI State
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [localVolume, setLocalVolume] = useState<number | null>(null);
  const [isLoadingSong, setIsLoadingSong] = useState(false);
  const [isAudioAutoplayBlocked, setIsAudioAutoplayBlocked] = useState(false);
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);

  // User/Petugas Local Preference (allows switching source & selecting tracks without mutating Admin DB)
  const [preferredSource, setPreferredSource] = useState<MusicSourceType | null>(() => {
    if (typeof window === 'undefined') return null;
    const saved = window.localStorage.getItem(LS_SOURCE_KEY);
    return saved === 'upload' || saved === 'youtube' ? saved : null;
  });
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(LS_PLAYLIST_KEY);
  });
  const [selectedSongId, setSelectedSongId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(LS_SONG_KEY);
  });
  const [userInitiatedPlay, setUserInitiatedPlay] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isAudioPlayingRef = useRef(false);
  const loadedYtKeyRef = useRef<string | null>(null);
  const loadedSongKeyRef = useRef<string | null>(null);

  const isLoginPage = pathname === '/login';
  const isCekDaftarHadirPage =
    pathname === '/cek-daftar-hadir' ||
    pathname?.startsWith('/cek-daftar-hadir') ||
    pathname === '/daftar-hadir/cek' ||
    pathname?.startsWith('/daftar-hadir/cek');
  const isLayarInformasiPage = pathname === '/layar-informasi' || pathname?.startsWith('/layar-informasi');
  const isSpecialFullscreenPage = isLayarInformasiPage || isCekDaftarHadirPage;
  const shouldHidePlayer = !user || isLoginPage || isSpecialFullscreenPage;

  // Listen to Music Backsound Config
  const configRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/music_backsound/config');
  }, [database]);
  const { data: configData } = useObject(configRef);
  const config = configData as BacksoundConfig | null;

  // Listen to Uploaded Songs List
  const songsRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/music_backsound/songs');
  }, [database]);
  const { data: songsData } = useObject(songsRef);

  // Listen to YouTube Playlists List
  const playlistsRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/music_backsound/youtube_playlists');
  }, [database]);
  const { data: playlistsData } = useObject(playlistsRef);

  // Parse Uploaded Songs
  const songsList = useMemo<BacksoundSong[]>(() => {
    if (!songsData || typeof songsData !== 'object') return [];
    const list: BacksoundSong[] = [];
    if (Array.isArray(songsData)) {
      songsData.forEach((s, idx) => {
        if (s && typeof s === 'object') {
          list.push({ ...s, id: s.id || `song_${idx}` });
        }
      });
    } else {
      Object.entries(songsData).forEach(([key, val]: [string, any]) => {
        if (key !== 'id' && val && typeof val === 'object') {
          list.push({ ...val, id: val.id || key });
        }
      });
    }
    list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    return list;
  }, [songsData]);

  // Parse YouTube Playlists
  const playlistsList = useMemo<YoutubePlaylist[]>(() => {
    if (!playlistsData || typeof playlistsData !== 'object') return [];
    const list: YoutubePlaylist[] = [];
    Object.entries(playlistsData).forEach(([key, val]: [string, any]) => {
      if (key !== 'id' && val && typeof val === 'object') {
        const tracks = Array.isArray(val.tracks)
          ? val.tracks
          : val.tracks && typeof val.tracks === 'object'
            ? Object.values(val.tracks)
            : [];
        list.push({
          ...val,
          id: val.id || key,
          tracks: tracks as YoutubeTrack[],
        });
      }
    });
    list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    return list;
  }, [playlistsData]);

  // Determine effective source ('upload' | 'youtube')
  const effectiveSource: MusicSourceType = useMemo(() => {
    if (preferredSource === 'youtube' && playlistsList.length > 0) return 'youtube';
    if (preferredSource === 'upload' && songsList.length > 0) return 'upload';
    if (config?.sourceType === 'youtube' && playlistsList.length > 0) return 'youtube';
    if (config?.sourceType === 'upload' && songsList.length > 0) return 'upload';
    if (playlistsList.length > 0) return 'youtube';
    return 'upload';
  }, [preferredSource, config?.sourceType, playlistsList.length, songsList.length]);

  // Determine active uploaded song
  const activeSong = useMemo<BacksoundSong | null>(() => {
    if (songsList.length === 0) return null;
    if (selectedSongId) {
      const found = songsList.find((s) => s.id === selectedSongId);
      if (found) return found;
    }
    if (config?.activeSongId) {
      const found = songsList.find((s) => s.id === config.activeSongId);
      if (found) return found;
    }
    const explicitActive = songsList.find((s) => s.isActive);
    return explicitActive || songsList[0] || null;
  }, [songsList, selectedSongId, config?.activeSongId]);

  // Determine active YouTube playlist
  const activePlaylist = useMemo<YoutubePlaylist | null>(() => {
    if (playlistsList.length === 0) return null;
    if (selectedPlaylistId) {
      const found = playlistsList.find((p) => p.id === selectedPlaylistId);
      if (found) return found;
    }
    if (config?.activePlaylistId) {
      const found = playlistsList.find((p) => p.id === config.activePlaylistId);
      if (found) return found;
    }
    const explicitActive = playlistsList.find((p) => p.isActive);
    return explicitActive || playlistsList[0] || null;
  }, [playlistsList, selectedPlaylistId, config?.activePlaylistId]);

  const effectiveVolume = localVolume !== null ? localVolume : (config?.volume ?? 50);

  // Initialize YouTube IFrame Player
  const ytPlayer = useYoutubePlayer({
    containerRef: ytContainerRef,
    enabled: !shouldHidePlayer && playlistsList.length > 0,
    volume: effectiveVolume,
    muted: isMuted,
  });

  const isPlaying = effectiveSource === 'youtube' ? ytPlayer.isPlaying : isAudioPlaying;
  const isAutoplayBlocked =
    effectiveSource === 'youtube' ? ytPlayer.isAutoplayBlocked : isAudioAutoplayBlocked;

  // Close popover when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsPopoverOpen(false);
      }
    };
    if (isPopoverOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isPopoverOpen]);

  // Initialize native HTML5 Audio element once
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = 'auto';

      audio.onplay = () => {
        setIsAudioPlaying(true);
        isAudioPlayingRef.current = true;
        setIsAudioAutoplayBlocked(false);
      };

      audio.onpause = () => {
        setIsAudioPlaying(false);
        isAudioPlayingRef.current = false;
      };

      audio.onerror = (e) => {
        console.warn('Background audio error:', e);
        setIsAudioPlaying(false);
        isAudioPlayingRef.current = false;
      };

      audioRef.current = audio;
    }

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  // Handle advancing to next uploaded song when audio ends and there are multiple uploaded songs
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    audio.onended = () => {
      if (songsList.length > 1 && activeSong) {
        const idx = songsList.findIndex((s) => s.id === activeSong.id);
        const nextIdx = (idx + 1) % songsList.length;
        const nextSong = songsList[nextIdx];
        if (nextSong) {
          setSelectedSongId(nextSong.id);
          setUserInitiatedPlay(true);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(LS_SONG_KEY, nextSong.id);
          }
        }
      } else if (config?.loop !== false) {
        audio.currentTime = 0;
        audio.play().catch(() => {});
      }
    };
  }, [songsList, activeSong, config?.loop]);

  // Update HTML5 Audio volume in real-time
  useEffect(() => {
    if (!audioRef.current) return;
    const normalizedVol = Math.max(0, Math.min(1, effectiveVolume / 100));
    audioRef.current.volume = isMuted ? 0 : normalizedVol;
  }, [effectiveVolume, isMuted]);

  // Effect: Coordinate Uploaded Audio Playback
  useEffect(() => {
    if (shouldHidePlayer || !database || effectiveSource !== 'upload') {
      if (audioRef.current && isAudioPlayingRef.current) {
        audioRef.current.pause();
      }
      if (effectiveSource !== 'upload') {
        loadedSongKeyRef.current = null;
      }
      return;
    }

    if (!activeSong) {
      if (audioRef.current && isAudioPlayingRef.current) {
        audioRef.current.pause();
      }
      loadedSongKeyRef.current = null;
      return;
    }

    const isGloballyDisabled = config && config.enabled === false;
    const shouldAutoPlay = !isGloballyDisabled || userInitiatedPlay;

    let isCancelled = false;

    const prepareAndPlay = async () => {
      try {
        setIsLoadingSong(true);

        let blobUrl = audioBlobUrlCache[activeSong.id];
        if (!blobUrl) {
          const chunksSnap = await get(ref(database, `settings/music_backsound/song_chunks/${activeSong.id}`));
          if (isCancelled) return;

          if (chunksSnap.exists()) {
            const rawChunks = chunksSnap.val();
            const chunkArr: string[] = Array.isArray(rawChunks)
              ? rawChunks
              : Object.keys(rawChunks)
                  .sort((a, b) => Number(a) - Number(b))
                  .map((k) => rawChunks[k]);

            blobUrl = chunksToBlobUrl(chunkArr, activeSong.mimeType || 'audio/mpeg');
            if (blobUrl) {
              audioBlobUrlCache[activeSong.id] = blobUrl;
            }
          }
        }

        if (isCancelled || !blobUrl || !audioRef.current) {
          setIsLoadingSong(false);
          return;
        }

        if (audioRef.current.src !== blobUrl) {
          audioRef.current.src = blobUrl;
        }

        audioRef.current.volume = isMuted ? 0 : Math.max(0, Math.min(1, effectiveVolume / 100));
        audioRef.current.loop = songsList.length === 1 && config?.loop !== false;
        loadedSongKeyRef.current = activeSong.id;

        if (!shouldAutoPlay) {
          audioRef.current.pause();
          setIsLoadingSong(false);
          return;
        }

        const playPromise = audioRef.current.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              setIsAudioAutoplayBlocked(false);
            })
            .catch((err) => {
              if (err.name === 'NotAllowedError') {
                setIsAudioAutoplayBlocked(true);

                const handleFirstInteraction = () => {
                  if (audioRef.current && effectiveSource === 'upload' && (!config || config.enabled !== false)) {
                    audioRef.current.play().catch(() => {});
                  }
                };

                window.addEventListener('click', handleFirstInteraction, { once: true });
                window.addEventListener('keydown', handleFirstInteraction, { once: true });
                window.addEventListener('touchstart', handleFirstInteraction, { once: true });
              }
            });
        }
      } catch (err) {
        console.error('Failed to load background music song:', err);
      } finally {
        if (!isCancelled) setIsLoadingSong(false);
      }
    };

    prepareAndPlay();

    return () => {
      isCancelled = true;
    };
  }, [
    shouldHidePlayer,
    database,
    effectiveSource,
    activeSong,
    songsList.length,
    config?.enabled,
    config?.loop,
    userInitiatedPlay,
  ]);

  // Effect: Coordinate YouTube Playlist Playback
  useEffect(() => {
    if (shouldHidePlayer || effectiveSource !== 'youtube' || !activePlaylist) {
      if (ytPlayer.isPlaying) {
        ytPlayer.pause();
      }
      if (effectiveSource !== 'youtube') {
        loadedYtKeyRef.current = null;
      }
      return;
    }

    const isGloballyDisabled = config && config.enabled === false;
    const shouldAutoPlay = !isGloballyDisabled || userInitiatedPlay;
    const loadKey = `${activePlaylist.id}:${activePlaylist.playlistId}:${activePlaylist.updatedAt || 0}`;

    if (loadedYtKeyRef.current !== loadKey && ytPlayer.isReady) {
      loadedYtKeyRef.current = loadKey;
      ytPlayer.loadPlaylist(activePlaylist.playlistId, {
        isSingleVideo: !!activePlaylist.isSingleVideo,
        startIndex: 0,
        autoplay: shouldAutoPlay,
        loop: config?.loop !== false,
        fallbackVideoIds: (activePlaylist.tracks || []).map((t) => t.videoId),
      });
    } else if (loadedYtKeyRef.current === loadKey && isGloballyDisabled && !userInitiatedPlay && ytPlayer.isPlaying) {
      ytPlayer.pause();
    }
  }, [
    shouldHidePlayer,
    effectiveSource,
    activePlaylist,
    ytPlayer.isReady,
    config?.enabled,
    config?.loop,
    userInitiatedPlay,
  ]);

  // Keep YouTube loop setting synced
  useEffect(() => {
    ytPlayer.setLoop(config?.loop !== false);
  }, [config?.loop]);

  // Listen for login event & admin preview pause event
  useEffect(() => {
    const handleLoginPlay = () => {
      if (config && config.enabled === false) return;
      setUserInitiatedPlay(true);
      if (effectiveSource === 'youtube') {
        ytPlayer.play();
      } else if (audioRef.current) {
        audioRef.current.play().catch(() => {});
      }
    };

    const handlePauseBacksound = () => {
      if (audioRef.current && isAudioPlayingRef.current) {
        audioRef.current.pause();
      }
      if (ytPlayer.isPlaying) {
        ytPlayer.pause();
      }
    };

    window.addEventListener('simpu:play-music', handleLoginPlay);
    window.addEventListener('simpu:pause-backsound', handlePauseBacksound);
    return () => {
      window.removeEventListener('simpu:play-music', handleLoginPlay);
      window.removeEventListener('simpu:pause-backsound', handlePauseBacksound);
    };
  }, [config?.enabled, effectiveSource, ytPlayer.play, ytPlayer.pause, ytPlayer.isPlaying]);

  // Switch Source Handler (for Petugas & Admin in Topbar Menu)
  const handleSelectSource = useCallback(
    (nextSource: MusicSourceType) => {
      if (nextSource === 'upload' && songsList.length === 0) return;
      if (nextSource === 'youtube' && playlistsList.length === 0) return;

      setPreferredSource(nextSource);
      setUserInitiatedPlay(true);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LS_SOURCE_KEY, nextSource);
      }

      if (nextSource === 'youtube') {
        if (audioRef.current) audioRef.current.pause();
        loadedYtKeyRef.current = null; // Force load & play on switch
      } else {
        ytPlayer.pause();
        loadedSongKeyRef.current = null;
      }
    },
    [songsList.length, playlistsList.length, ytPlayer.pause]
  );

  // Switch Playlist (when multiple YouTube playlists configured)
  const handleSelectPlaylist = useCallback(
    (playlist: YoutubePlaylist) => {
      setSelectedPlaylistId(playlist.id);
      setUserInitiatedPlay(true);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LS_PLAYLIST_KEY, playlist.id);
      }
      if (effectiveSource !== 'youtube') {
        setPreferredSource('youtube');
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LS_SOURCE_KEY, 'youtube');
        }
        if (audioRef.current) audioRef.current.pause();
      }
      loadedYtKeyRef.current = `${playlist.id}:${playlist.playlistId}:${playlist.updatedAt || 0}`;
      ytPlayer.loadPlaylist(playlist.playlistId, {
        isSingleVideo: !!playlist.isSingleVideo,
        startIndex: 0,
        autoplay: true,
        loop: config?.loop !== false,
        fallbackVideoIds: (playlist.tracks || []).map((t) => t.videoId),
      });
    },
    [effectiveSource, ytPlayer.loadPlaylist, config?.loop]
  );

  // Play specific YouTube track in active playlist
  const handlePlayYoutubeTrack = useCallback(
    (trackIndex: number, track: YoutubeTrack) => {
      setUserInitiatedPlay(true);
      if (effectiveSource !== 'youtube') {
        setPreferredSource('youtube');
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LS_SOURCE_KEY, 'youtube');
        }
        if (audioRef.current) audioRef.current.pause();
      }
      if (activePlaylist) {
        const expectedKey = `${activePlaylist.id}:${activePlaylist.playlistId}:${activePlaylist.updatedAt || 0}`;
        if (loadedYtKeyRef.current !== expectedKey) {
          loadedYtKeyRef.current = expectedKey;
          ytPlayer.loadPlaylist(activePlaylist.playlistId, {
            isSingleVideo: !!activePlaylist.isSingleVideo,
            startIndex: trackIndex,
            autoplay: true,
            loop: config?.loop !== false,
            fallbackVideoIds: (activePlaylist.tracks || []).map((t) => t.videoId),
          });
          return;
        }
      }
      ytPlayer.playAt(trackIndex, track.videoId);
    },
    [effectiveSource, activePlaylist, ytPlayer.loadPlaylist, ytPlayer.playAt, config?.loop]
  );

  // Play specific Uploaded song
  const handlePlayUploadedSong = useCallback(
    (song: BacksoundSong) => {
      setUserInitiatedPlay(true);
      setSelectedSongId(song.id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LS_SONG_KEY, song.id);
      }
      if (effectiveSource !== 'upload') {
        setPreferredSource('upload');
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LS_SOURCE_KEY, 'upload');
        }
        ytPlayer.pause();
      } else if (activeSong?.id === song.id && audioRef.current) {
        if (isAudioPlaying) {
          audioRef.current.pause();
        } else {
          audioRef.current.play().catch(() => {});
        }
      }
    },
    [effectiveSource, activeSong?.id, isAudioPlaying, ytPlayer.pause]
  );

  const togglePlay = useCallback(() => {
    setUserInitiatedPlay(true);
    if (effectiveSource === 'youtube') {
      if (ytPlayer.isPlaying) {
        ytPlayer.pause();
      } else {
        ytPlayer.play();
      }
    } else {
      if (!audioRef.current) return;
      if (isAudioPlaying) {
        audioRef.current.pause();
      } else {
        audioRef.current.play().catch(() => {});
      }
    }
  }, [effectiveSource, isAudioPlaying, ytPlayer.isPlaying, ytPlayer.play, ytPlayer.pause]);

  const handleNext = useCallback(() => {
    setUserInitiatedPlay(true);
    if (effectiveSource === 'youtube') {
      ytPlayer.next();
    } else if (songsList.length > 1 && activeSong) {
      const idx = songsList.findIndex((s) => s.id === activeSong.id);
      const nextSong = songsList[(idx + 1) % songsList.length];
      if (nextSong) handlePlayUploadedSong(nextSong);
    }
  }, [effectiveSource, ytPlayer.next, songsList, activeSong, handlePlayUploadedSong]);

  const handlePrev = useCallback(() => {
    setUserInitiatedPlay(true);
    if (effectiveSource === 'youtube') {
      ytPlayer.prev();
    } else if (songsList.length > 1 && activeSong) {
      const idx = songsList.findIndex((s) => s.id === activeSong.id);
      const prevSong = songsList[(idx - 1 + songsList.length) % songsList.length];
      if (prevSong) handlePlayUploadedSong(prevSong);
    }
  }, [effectiveSource, ytPlayer.prev, songsList, activeSong, handlePlayUploadedSong]);

  const toggleMute = useCallback(() => {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    if (audioRef.current) {
      audioRef.current.volume = nextMute ? 0 : Math.max(0, Math.min(1, effectiveVolume / 100));
    }
  }, [isMuted, effectiveVolume]);

  // Build effective YouTube track list (prefer stored tracks, fallback to YT player's loaded IDs)
  const displayYtTracks = useMemo<YoutubeTrack[]>(() => {
    const stored = activePlaylist?.tracks || [];
    if (stored.length > 0) return stored;
    if (ytPlayer.playlistVideoIds.length > 0) {
      return ytPlayer.playlistVideoIds.map((vid, idx) => ({
        videoId: vid,
        title:
          vid === ytPlayer.currentVideoId && ytPlayer.currentTitle
            ? ytPlayer.currentTitle
            : `Lagu YouTube #${idx + 1}`,
        author:
          vid === ytPlayer.currentVideoId && ytPlayer.currentAuthor
            ? ytPlayer.currentAuthor
            : activePlaylist?.author,
        thumbnail: getYoutubeThumbnail(vid),
      }));
    }
    return [];
  }, [activePlaylist, ytPlayer.playlistVideoIds, ytPlayer.currentVideoId, ytPlayer.currentTitle, ytPlayer.currentAuthor]);

  // Current Track Display Title & Subtitle
  const currentTrackTitle = useMemo(() => {
    if (effectiveSource === 'youtube') {
      if (ytPlayer.currentTitle) return ytPlayer.currentTitle;
      const trackByIdx = displayYtTracks[ytPlayer.currentIndex];
      if (trackByIdx?.title) return trackByIdx.title;
      return activePlaylist?.title || 'Playlist YouTube';
    }
    return activeSong?.title || 'Musik Backsound';
  }, [effectiveSource, ytPlayer.currentTitle, ytPlayer.currentIndex, displayYtTracks, activePlaylist?.title, activeSong?.title]);

  const currentTrackSubtitle = useMemo(() => {
    if (effectiveSource === 'youtube') {
      return (
        ytPlayer.currentAuthor ||
        displayYtTracks[ytPlayer.currentIndex]?.author ||
        activePlaylist?.title ||
        'YouTube Playlist'
      );
    }
    return activeSong?.fileName || 'Audio Upload';
  }, [effectiveSource, ytPlayer.currentAuthor, ytPlayer.currentIndex, displayYtTracks, activePlaylist?.title, activeSong?.fileName]);

  // Hide widget completely if not logged in or on special pages
  if (shouldHidePlayer) {
    return null;
  }

  // Hide only if neither uploaded songs nor YouTube playlists exist
  const hasAnyMusic = songsList.length > 0 || playlistsList.length > 0;
  if (!hasAnyMusic && !isPlaying) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative inline-flex items-center shrink-0">
      {/* Persistent Offscreen YouTube IFrame Container (must stay outside popover conditional!) */}
      <div
        ref={ytContainerRef}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-[240px] h-[135px] opacity-0 pointer-events-none overflow-hidden"
      />

      {/* Top Bar Header Pill */}
      <button
        type="button"
        onClick={() => setIsPopoverOpen((prev) => !prev)}
        className={cn(
          'group relative flex items-center justify-center sm:justify-start gap-1 sm:gap-2 w-9 h-9 sm:w-auto sm:h-auto p-0 sm:px-3 sm:py-1 rounded-xl sm:rounded-full border transition-all duration-300 shadow-xs select-none shrink-0 active:scale-95',
          isPlaying
            ? effectiveSource === 'youtube'
              ? 'bg-rose-700 dark:bg-rose-900/90 text-white border-rose-400/40 shadow-rose-500/20'
              : 'bg-[#0b5a48] dark:bg-[#134e40] text-white border-emerald-400/40 shadow-emerald-500/20'
            : 'bg-slate-50/90 sm:bg-slate-100 dark:bg-emerald-950/40 sm:dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200/90 sm:border-slate-200 dark:border-emerald-900/60 sm:dark:border-slate-700'
        )}
        title={`Backsound (${effectiveSource === 'youtube' ? 'YouTube' : 'Upload'}): ${currentTrackTitle}`}
        aria-label="Kontrol Musik & Playlist Backsound"
      >
        {effectiveSource === 'youtube' ? (
          <Youtube
            className={cn(
              'w-4 h-4 shrink-0 transition-transform',
              isPlaying ? 'text-rose-200 animate-pulse' : 'text-rose-600 dark:text-rose-400'
            )}
          />
        ) : (
          <Disc3
            className={cn(
              'w-4 h-4 shrink-0 transition-transform',
              isPlaying
                ? 'animate-spin text-emerald-300'
                : 'text-slate-500 dark:text-slate-400 group-hover:rotate-45'
            )}
            style={{ animationDuration: '3.5s' }}
          />
        )}

        {/* Animated Equalizer Soundbars when Playing */}
        {isPlaying ? (
          <div className="hidden sm:flex items-center gap-0.5 h-3 shrink-0">
            <span
              className={cn(
                'w-0.5 rounded-full animate-bounce [animation-delay:-0.3s] h-2.5',
                effectiveSource === 'youtube' ? 'bg-rose-200' : 'bg-emerald-400 dark:bg-emerald-300'
              )}
            />
            <span
              className={cn(
                'w-0.5 rounded-full animate-bounce [animation-delay:-0.15s] h-3.5',
                effectiveSource === 'youtube' ? 'bg-rose-200' : 'bg-emerald-400 dark:bg-emerald-300'
              )}
            />
            <span
              className={cn(
                'w-0.5 rounded-full animate-bounce [animation-delay:-0.45s] h-2',
                effectiveSource === 'youtube' ? 'bg-rose-200' : 'bg-emerald-400 dark:bg-emerald-300'
              )}
            />
          </div>
        ) : (
          <span className="hidden sm:flex relative h-2 w-2 shrink-0">
            <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-400 dark:bg-slate-500" />
          </span>
        )}

        <span className="hidden sm:inline text-xs font-extrabold max-w-[135px] md:max-w-[175px] truncate leading-tight">
          {currentTrackTitle}
        </span>

        <ChevronDown
          className={cn(
            'hidden sm:block w-3.5 h-3.5 shrink-0 opacity-70 transition-transform duration-200',
            isPopoverOpen && 'rotate-180 opacity-100'
          )}
        />
      </button>

      {/* Topbar Popover Card */}
      {isPopoverOpen && (
        <div className="fixed left-3 right-3 top-[calc(60px+env(safe-area-inset-top,0px))] sm:left-auto sm:right-0 sm:absolute sm:top-full sm:mt-2 z-50 flex flex-col bg-white dark:bg-[#0f1d24] border border-slate-200/90 dark:border-[#1d3540] rounded-2xl p-3.5 shadow-2xl sm:w-[350px] animate-in fade-in zoom-in-95 duration-150">
          {/* Header Inside Card */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-2.5 mb-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={cn(
                  'w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs',
                  isPlaying
                    ? effectiveSource === 'youtube'
                      ? 'bg-gradient-to-tr from-rose-600 to-red-500 text-white'
                      : 'bg-gradient-to-tr from-emerald-600 to-teal-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                )}
              >
                {effectiveSource === 'youtube' ? (
                  <Youtube className="w-4 h-4" />
                ) : (
                  <Music2 className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <span
                  className={cn(
                    'text-[9px] font-black uppercase tracking-wider block leading-none',
                    effectiveSource === 'youtube'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  )}
                >
                  {effectiveSource === 'youtube' ? 'Playlist YouTube' : 'Musik Upload'}
                </span>
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate block mt-0.5">
                  {currentTrackTitle}
                </span>
                <span className="text-[10px] text-slate-400 truncate block">
                  {currentTrackSubtitle}
                </span>
              </div>
            </div>

            <span
              className={cn(
                'text-[9px] font-bold px-2 py-0.5 rounded-full shrink-0',
                isPlaying
                  ? effectiveSource === 'youtube'
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
              )}
            >
              {ytPlayer.isBuffering || isLoadingSong ? 'Memuat...' : isPlaying ? 'Diputar' : 'Dijeda'}
            </span>
          </div>

          {/* Source Switcher (Upload vs YouTube Playlist) for All Petugas */}
          <div className="mb-2.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 grid grid-cols-2 gap-1">
            <button
              type="button"
              disabled={songsList.length === 0}
              onClick={() => handleSelectSource('upload')}
              className={cn(
                'flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all',
                effectiveSource === 'upload'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                songsList.length === 0 && 'opacity-40 cursor-not-allowed'
              )}
              title={songsList.length === 0 ? 'Belum ada musik upload' : 'Putar musik yang diupload'}
            >
              <FileAudio className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Upload ({songsList.length})</span>
            </button>

            <button
              type="button"
              disabled={playlistsList.length === 0}
              onClick={() => handleSelectSource('youtube')}
              className={cn(
                'flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all',
                effectiveSource === 'youtube'
                  ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                playlistsList.length === 0 && 'opacity-40 cursor-not-allowed'
              )}
              title={playlistsList.length === 0 ? 'Belum ada playlist YouTube' : 'Putar melalui Playlist YouTube'}
            >
              <Youtube className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">YouTube ({playlistsList.length})</span>
            </button>
          </div>

          {/* Autoplay Blocked Banner */}
          {isAutoplayBlocked && (
            <div className="mb-2.5 p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-[10px] leading-tight flex items-center justify-between gap-1.5">
              <span>Browser membatasi suara otomatis:</span>
              <button
                type="button"
                onClick={togglePlay}
                className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] shrink-0 active:scale-95"
              >
                Putar
              </button>
            </div>
          )}

          {/* YouTube Error Notice */}
          {effectiveSource === 'youtube' && ytPlayer.errorMessage && (
            <div className="mb-2.5 p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-[10px] leading-snug flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{ytPlayer.errorMessage}</span>
            </div>
          )}

          {/* Player Actions Row */}
          <div className="flex items-center justify-between gap-1.5 py-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrev}
                disabled={effectiveSource === 'upload' && songsList.length <= 1}
                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                title="Lagu Sebelumnya"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                disabled={isLoadingSong && effectiveSource === 'upload'}
                className={cn(
                  'flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold text-xs transition-all active:scale-95 shadow-xs',
                  isPlaying
                    ? effectiveSource === 'youtube'
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90'
                )}
              >
                {(isLoadingSong && effectiveSource === 'upload') || ytPlayer.isBuffering ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                )}
                <span>{isPlaying ? 'Jeda' : 'Putar'}</span>
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={effectiveSource === 'upload' && songsList.length <= 1}
                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                title="Lagu Berikutnya"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Mute Button */}
            <button
              type="button"
              onClick={toggleMute}
              className={cn(
                'w-8 h-8 rounded-xl flex items-center justify-center transition-colors active:scale-95',
                isMuted
                  ? 'bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              )}
              title={isMuted ? 'Bunyikan' : 'Bisukan'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          {/* Real-time Volume Slider */}
          <div className="pt-2 pb-2 space-y-1.5 border-t border-slate-100 dark:border-slate-800/80 mt-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1">
                {effectiveVolume === 0 || isMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                ) : effectiveVolume < 50 ? (
                  <Volume1 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>Volume</span>
              </span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400">
                {isMuted ? '0%' : `${effectiveVolume}%`}
              </span>
            </div>

            <Slider
              value={[isMuted ? 0 : effectiveVolume]}
              min={0}
              max={100}
              step={1}
              onValueChange={(vals) => {
                const newVol = vals[0] ?? 50;
                setLocalVolume(newVol);
                if (isMuted) setIsMuted(false);
                if (audioRef.current) {
                  audioRef.current.volume = newVol / 100;
                }
              }}
              className="cursor-pointer"
            />
          </div>

          {/* Playlist / Track List Section (Read-only display & playback for all petugas) */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <ListMusic
                  className={cn(
                    'w-3.5 h-3.5',
                    effectiveSource === 'youtube' ? 'text-rose-500' : 'text-emerald-600'
                  )}
                />
                <span>
                  {effectiveSource === 'youtube'
                    ? activePlaylist?.title || 'Daftar Putar YouTube'
                    : 'Daftar Lagu Upload'}
                </span>
              </span>
              <span className="text-[10px] font-semibold text-slate-400">
                {effectiveSource === 'youtube'
                  ? `${displayYtTracks.length} Lagu`
                  : `${songsList.length} Lagu`}
              </span>
            </div>

            {/* Multiple YouTube Playlists Selector Pills */}
            {effectiveSource === 'youtube' && playlistsList.length > 1 && (
              <div className="flex items-center gap-1 overflow-x-auto pb-1">
                {playlistsList.map((pl) => {
                  const isSel = activePlaylist?.id === pl.id;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => handleSelectPlaylist(pl)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 transition-colors border',
                        isSel
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                      )}
                    >
                      {pl.title}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Track List */}
            {effectiveSource === 'youtube' ? (
              displayYtTracks.length > 0 ? (
                <div className="max-h-[190px] overflow-y-auto rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 divide-y divide-slate-100 dark:divide-slate-800/80">
                  {displayYtTracks.map((track, idx) => {
                    const isActiveTrack =
                      ytPlayer.currentVideoId === track.videoId ||
                      (!ytPlayer.currentVideoId && ytPlayer.currentIndex === idx);
                    return (
                      <button
                        key={`${track.videoId}-${idx}`}
                        type="button"
                        onClick={() => handlePlayYoutubeTrack(idx, track)}
                        className={cn(
                          'w-full flex items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-rose-50/70 dark:hover:bg-rose-950/25',
                          isActiveTrack && 'bg-rose-50 dark:bg-rose-950/35'
                        )}
                      >
                        <div className="w-5 text-center shrink-0">
                          {isActiveTrack && isPlaying ? (
                            <div className="flex items-end justify-center gap-0.5 h-3">
                              <span className="w-0.5 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.3s] h-2" />
                              <span className="w-0.5 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.15s] h-3" />
                              <span className="w-0.5 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.45s] h-1.5" />
                            </div>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-400">{idx + 1}</span>
                          )}
                        </div>
                        {track.thumbnail && (
                          <img
                            src={track.thumbnail}
                            alt={track.title}
                            className="w-8 h-6 rounded object-cover shrink-0 border border-slate-200/60 dark:border-slate-700"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              'text-[11px] font-bold truncate',
                              isActiveTrack
                                ? 'text-rose-700 dark:text-rose-300'
                                : 'text-slate-800 dark:text-slate-100'
                            )}
                          >
                            {track.title}
                          </p>
                          {track.author && (
                            <p className="text-[9px] text-slate-400 truncate">{track.author}</p>
                          )}
                        </div>
                        {track.durationText && (
                          <span className="text-[9px] font-mono text-slate-400 shrink-0">
                            {track.durationText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 text-center">
                  Playlist sedang dimuat atau belum memiliki daftar lagu.
                </div>
              )
            ) : songsList.length > 0 ? (
              <div className="max-h-[190px] overflow-y-auto rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 divide-y divide-slate-100 dark:divide-slate-800/80">
                {songsList.map((song, idx) => {
                  const isActiveSong = activeSong?.id === song.id;
                  return (
                    <button
                      key={song.id}
                      type="button"
                      onClick={() => handlePlayUploadedSong(song)}
                      className={cn(
                        'w-full flex items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-emerald-50/70 dark:hover:bg-emerald-950/25',
                        isActiveSong && 'bg-emerald-50 dark:bg-emerald-950/35'
                      )}
                    >
                      <div className="w-5 text-center shrink-0">
                        {isActiveSong && isPlaying ? (
                          <div className="flex items-end justify-center gap-0.5 h-3">
                            <span className="w-0.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:-0.3s] h-2" />
                            <span className="w-0.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:-0.15s] h-3" />
                            <span className="w-0.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:-0.45s] h-1.5" />
                          </div>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400">{idx + 1}</span>
                        )}
                      </div>
                      <div className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Disc3 className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            'text-[11px] font-bold truncate',
                            isActiveSong
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-800 dark:text-slate-100'
                          )}
                        >
                          {song.title}
                        </p>
                        <p className="text-[9px] text-slate-400 truncate">{song.fileName}</p>
                      </div>
                      {song.duration ? (
                        <span className="text-[9px] font-mono text-slate-400 shrink-0">
                          {formatDuration(song.duration)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 text-center">
                Belum ada musik yang diupload oleh Administrator.
              </div>
            )}
          </div>

          {/* Admin Direct Shortcut to Settings Music (Hidden for non-admin petugas) */}
          {isAdmin && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 mt-2">
              <Link
                href="/settings-music"
                onClick={() => setIsPopoverOpen(false)}
                className="flex items-center justify-between w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors text-[11px] font-bold group"
              >
                <span className="flex items-center gap-1.5">
                  <Settings2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Pengaturan & Setting Playlist</span>
                </span>
                <ExternalLink className="w-3 h-3 opacity-60 group-hover:opacity-100 transition-opacity" />
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
