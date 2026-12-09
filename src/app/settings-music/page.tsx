'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAdmin } from '@/hooks/use-admin';
import { useDatabase, useMemoFirebase, useObject } from '@/firebase';
import { ref, get, set, update, remove } from 'firebase/database';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useToast } from '@/hooks/use-toast';
import { useYoutubePlayer } from '@/hooks/use-youtube-player';
import {
  Music,
  Upload,
  Play,
  Pause,
  Trash2,
  Edit3,
  Volume2,
  VolumeX,
  Volume1,
  CheckCircle2,
  Disc3,
  Loader2,
  Sparkles,
  Radio,
  Clock,
  HardDrive,
  FileAudio,
  ShieldCheck,
  Check,
  Plus,
  Youtube,
  ListMusic,
  Link2,
  RefreshCw,
  SkipBack,
  SkipForward,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import {
  BacksoundConfig,
  BacksoundSong,
  MusicSourceType,
  YoutubePlaylist,
  YoutubeTrack,
} from '@/types/music-backsound';
import {
  fileToBase64,
  splitBase64IntoChunks,
  chunksToBlobUrl,
  getAudioDuration,
  formatDuration,
  formatFileSize,
  generateSampleAmbientTone,
  audioBlobUrlCache,
} from '@/lib/music-service';
import { cn } from '@/lib/utils';

export default function SettingsMusicPage() {
  const router = useRouter();
  const { user, isAdmin, isAdminLoading } = useAdmin();
  const database = useDatabase();
  const { toast } = useToast();

  // Firebase Realtime Listeners
  const configRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/music_backsound/config');
  }, [database]);
  const { data: configData } = useObject(configRef);
  const config = configData as BacksoundConfig | null;

  const songsRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/music_backsound/songs');
  }, [database]);
  const { data: songsData } = useObject(songsRef);

  const playlistsRef = useMemoFirebase(() => {
    if (!database) return null;
    return ref(database, 'settings/music_backsound/youtube_playlists');
  }, [database]);
  const { data: playlistsData } = useObject(playlistsRef);

  // Local State
  const [songsList, setSongsList] = useState<BacksoundSong[]>([]);
  const [playlistsList, setPlaylistsList] = useState<YoutubePlaylist[]>([]);
  const [activeTab, setActiveTab] = useState<'youtube' | 'upload'>('youtube');
  const [sourceType, setSourceType] = useState<MusicSourceType>('upload');
  const [volume, setVolume] = useState<number>(50);
  const [isEnabled, setIsEnabled] = useState<boolean>(true);
  const [autoplayOnLogin, setAutoplayOnLogin] = useState<boolean>(true);
  const [loopMode, setLoopMode] = useState<boolean>(true);

  // Preview Player State (Per-song audio preview in this admin menu)
  const [playingSongId, setPlayingSongId] = useState<string | null>(null);
  const [previewProgress, setPreviewProgress] = useState<number>(0);
  const [previewCurrentTime, setPreviewCurrentTime] = useState<number>(0);
  const [previewDuration, setPreviewDuration] = useState<number>(0);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // YouTube Preview Player State
  const ytPreviewContainerRef = useRef<HTMLDivElement | null>(null);
  const [previewingPlaylistId, setPreviewingPlaylistId] = useState<string | null>(null);
  const [expandedPlaylistIds, setExpandedPlaylistIds] = useState<Record<string, boolean>>({});

  const ytPreview = useYoutubePlayer({
    containerRef: ytPreviewContainerRef,
    enabled: true,
    volume,
    muted: false,
  });

  // Upload Modal State
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit Song Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingSong, setEditingSong] = useState<BacksoundSong | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editFile, setEditFile] = useState<File | null>(null);
  const [isEditActive, setIsEditActive] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  // Delete Song Confirm Dialog State
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingSong, setDeletingSong] = useState<BacksoundSong | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Sample song generating state
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);

  // Add YouTube Playlist State
  const [ytInputUrl, setYtInputUrl] = useState('');
  const [isFetchingYt, setIsFetchingYt] = useState(false);
  const [fetchedYtPreview, setFetchedYtPreview] = useState<{
    playlistId: string;
    isSingleVideo: boolean;
    url: string;
    title: string;
    author: string;
    thumbnail?: string;
    tracks: YoutubeTrack[];
  } | null>(null);
  const [customYtTitle, setCustomYtTitle] = useState('');
  const [isSavingYt, setIsSavingYt] = useState(false);

  // Edit YouTube Playlist Modal State
  const [isEditYtOpen, setIsEditYtOpen] = useState(false);
  const [editingYt, setEditingYt] = useState<YoutubePlaylist | null>(null);
  const [editYtTitle, setEditYtTitle] = useState('');
  const [editYtUrl, setEditYtUrl] = useState('');
  const [editYtActive, setEditYtActive] = useState(false);
  const [isSavingEditYt, setIsSavingEditYt] = useState(false);
  const [syncingYtId, setSyncingYtId] = useState<string | null>(null);

  // Delete YouTube Playlist Confirm State
  const [isDeleteYtOpen, setIsDeleteYtOpen] = useState(false);
  const [deletingYt, setDeletingYt] = useState<YoutubePlaylist | null>(null);
  const [isDeletingYt, setIsDeletingYt] = useState(false);

  // Volume debounce ref
  const volumeDebounceTimer = useRef<NodeJS.Timeout | null>(null);

  // Role Gate: Only Administrator can access
  useEffect(() => {
    if (!isAdminLoading) {
      if (!user) {
        router.push('/login');
      } else if (!isAdmin) {
        toast({
          variant: 'destructive',
          title: 'Akses Ditolak',
          description: 'Menu ini hanya bisa diakses oleh pengguna dengan Role: Administrator.',
        });
        router.push('/');
      }
    }
  }, [isAdmin, isAdminLoading, user, router, toast]);

  // Sync config data from Firebase
  useEffect(() => {
    if (config) {
      if (typeof config.volume === 'number') setVolume(config.volume);
      if (typeof config.enabled === 'boolean') setIsEnabled(config.enabled);
      if (typeof config.autoplayOnLogin === 'boolean') setAutoplayOnLogin(config.autoplayOnLogin);
      if (typeof config.loop === 'boolean') setLoopMode(config.loop);
      if (config.sourceType === 'youtube' || config.sourceType === 'upload') {
        setSourceType(config.sourceType);
      }
    }
  }, [config]);

  // Sync songs list from Firebase
  useEffect(() => {
    if (songsData && typeof songsData === 'object') {
      const parsed: BacksoundSong[] = [];
      if (Array.isArray(songsData)) {
        songsData.forEach((item, index) => {
          if (item && typeof item === 'object') {
            parsed.push({ ...item, id: item.id || `song_${index}` });
          }
        });
      } else {
        Object.entries(songsData).forEach(([key, val]: [string, any]) => {
          if (key !== 'id' && val && typeof val === 'object') {
            parsed.push({ ...val, id: val.id || key });
          }
        });
      }
      parsed.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      setSongsList(parsed);
    } else {
      setSongsList([]);
    }
  }, [songsData]);

  // Sync YouTube playlists from Firebase
  useEffect(() => {
    if (playlistsData && typeof playlistsData === 'object') {
      const parsed: YoutubePlaylist[] = [];
      Object.entries(playlistsData).forEach(([key, val]: [string, any]) => {
        if (key !== 'id' && val && typeof val === 'object') {
          const tracks = Array.isArray(val.tracks)
            ? val.tracks
            : val.tracks && typeof val.tracks === 'object'
              ? Object.values(val.tracks)
              : [];
          parsed.push({
            ...val,
            id: val.id || key,
            tracks: tracks as YoutubeTrack[],
          });
        }
      });
      parsed.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      setPlaylistsList(parsed);
    } else {
      setPlaylistsList([]);
    }
  }, [playlistsData]);

  // Set sensible default tab on initial load
  const hasSetInitialTab = useRef(false);
  useEffect(() => {
    if (hasSetInitialTab.current) return;
    if (config?.sourceType === 'upload' && songsList.length > 0) {
      setActiveTab('upload');
      hasSetInitialTab.current = true;
    } else if (config?.sourceType === 'youtube' || playlistsList.length > 0) {
      setActiveTab('youtube');
      hasSetInitialTab.current = true;
    }
  }, [config?.sourceType, songsList.length, playlistsList.length]);

  // Preview Audio Instance Setup
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const audio = new Audio();
    audio.preload = 'auto';

    audio.ontimeupdate = () => {
      setPreviewCurrentTime(Math.round(audio.currentTime));
      if (audio.duration && audio.duration > 0) {
        setPreviewProgress((audio.currentTime / audio.duration) * 100);
      }
    };

    audio.onloadedmetadata = () => {
      setPreviewDuration(Math.round(audio.duration || 0));
    };

    audio.onended = () => {
      setPlayingSongId(null);
      setPreviewProgress(0);
      setPreviewCurrentTime(0);
    };

    previewAudioRef.current = audio;

    return () => {
      audio.pause();
      audio.src = '';
    };
  }, []);

  // Update preview audio volume whenever volume changes
  useEffect(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.volume = Math.max(0, Math.min(1, volume / 100));
    }
  }, [volume]);

  // Real-time Volume Change Handler
  const handleVolumeChange = (newVol: number) => {
    setVolume(newVol);

    if (previewAudioRef.current) {
      previewAudioRef.current.volume = Math.max(0, Math.min(1, newVol / 100));
    }

    if (volumeDebounceTimer.current) {
      clearTimeout(volumeDebounceTimer.current);
    }

    volumeDebounceTimer.current = setTimeout(async () => {
      if (!database) return;
      try {
        await update(ref(database, 'settings/music_backsound/config'), {
          volume: newVol,
          updatedAt: Date.now(),
          updatedBy: user?.email || 'admin',
        });
      } catch (err) {
        console.error('Failed to update volume in database:', err);
      }
    }, 200);
  };

  // Switch Default Source Type ('upload' | 'youtube')
  const handleChangeSourceType = async (nextSource: MusicSourceType) => {
    setSourceType(nextSource);
    if (!database) return;
    try {
      await update(ref(database, 'settings/music_backsound/config'), {
        sourceType: nextSource,
        updatedAt: Date.now(),
        updatedBy: user?.email || 'admin',
      });
      toast({
        title:
          nextSource === 'youtube'
            ? 'Sumber Default: Playlist YouTube'
            : 'Sumber Default: Musik Upload',
        description:
          nextSource === 'youtube'
            ? 'Backsound utama kini memutar dari Playlist YouTube.'
            : 'Backsound utama kini memutar dari file musik yang diupload.',
      });
    } catch (err) {
      console.error(err);
      toast({
        variant: 'destructive',
        title: 'Gagal Menyimpan Sumber Musik',
        description: 'Terjadi kesalahan saat menyimpan ke database.',
      });
    }
  };

  // Toggle Master Backsound On/Off
  const handleToggleEnabled = async (checked: boolean) => {
    setIsEnabled(checked);
    if (!database) return;
    try {
      await update(ref(database, 'settings/music_backsound/config'), {
        enabled: checked,
        updatedAt: Date.now(),
      });
      toast({
        title: checked ? 'Musik Backsound Diaktifkan' : 'Musik Backsound Dinonaktifkan',
        description: checked
          ? 'Musik akan otomatis berputar saat pengguna login.'
          : 'Musik backsound dimatikan untuk seluruh pengguna aplikasi.',
      });
    } catch (err) {
      console.error(err);
      toast({ variant: 'destructive', title: 'Gagal Menyimpan', description: 'Terjadi kesalahan database.' });
    }
  };

  // Toggle Autoplay on Login
  const handleToggleAutoplay = async (checked: boolean) => {
    setAutoplayOnLogin(checked);
    if (!database) return;
    try {
      await update(ref(database, 'settings/music_backsound/config'), {
        autoplayOnLogin: checked,
        updatedAt: Date.now(),
      });
    } catch (err) {
      console.error(err);
    }
  };

  // Toggle Loop
  const handleToggleLoop = async (checked: boolean) => {
    setLoopMode(checked);
    ytPreview.setLoop(checked);
    if (!database) return;
    try {
      await update(ref(database, 'settings/music_backsound/config'), {
        loop: checked,
        updatedAt: Date.now(),
      });
    } catch (err) {
      console.error(err);
    }
  };

  // Pause global topbar player before previewing in admin settings
  const pauseGlobalBacksound = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('simpu:pause-backsound'));
    }
  };

  // ==================== YOUTUBE PLAYLIST HANDLERS ====================

  const handleFetchYoutubePreview = async () => {
    const trimmed = ytInputUrl.trim();
    if (!trimmed) {
      toast({
        variant: 'destructive',
        title: 'Link Kosong',
        description: 'Silakan tempelkan link Playlist YouTube terlebih dahulu.',
      });
      return;
    }

    setIsFetchingYt(true);
    setFetchedYtPreview(null);
    try {
      const res = await fetch('/api/youtube/playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal mengambil informasi playlist YouTube.');
      }
      setFetchedYtPreview({
        playlistId: data.playlistId,
        isSingleVideo: !!data.isSingleVideo,
        url: data.url,
        title: data.title,
        author: data.author || 'YouTube',
        thumbnail: data.thumbnail,
        tracks: Array.isArray(data.tracks) ? data.tracks : [],
      });
      setCustomYtTitle(data.title || '');
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Gagal Memuat Playlist',
        description: err.message || 'Pastikan link playlist valid dan bersifat Publik / Tidak Publik.',
      });
    } finally {
      setIsFetchingYt(false);
    }
  };

  const handleSaveYoutubePlaylist = async () => {
    if (!fetchedYtPreview || !database) return;
    const finalTitle = customYtTitle.trim() || fetchedYtPreview.title;
    if (!finalTitle) {
      toast({
        variant: 'destructive',
        title: 'Judul Playlist Kosong',
        description: 'Silakan isi nama playlist terlebih dahulu.',
      });
      return;
    }

    setIsSavingYt(true);
    try {
      const id = `yt_${Date.now()}`;
      const isFirstPlaylist = playlistsList.length === 0;

      const newPlaylist: YoutubePlaylist = {
        id,
        playlistId: fetchedYtPreview.playlistId,
        isSingleVideo: fetchedYtPreview.isSingleVideo,
        url: fetchedYtPreview.url,
        title: finalTitle,
        author: fetchedYtPreview.author,
        thumbnail: fetchedYtPreview.thumbnail || '',
        tracks: fetchedYtPreview.tracks,
        trackCount: fetchedYtPreview.tracks.length,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isActive: isFirstPlaylist,
      };

      const updates: Record<string, any> = {
        [`settings/music_backsound/youtube_playlists/${id}`]: newPlaylist,
      };

      if (isFirstPlaylist) {
        updates['settings/music_backsound/config/activePlaylistId'] = id;
        if (songsList.length === 0) {
          updates['settings/music_backsound/config/sourceType'] = 'youtube';
        }
      }

      await update(ref(database), updates);

      setYtInputUrl('');
      setFetchedYtPreview(null);
      setCustomYtTitle('');
      setExpandedPlaylistIds((prev) => ({ ...prev, [id]: true }));

      toast({
        title: 'Playlist YouTube Ditambahkan',
        description: `"${finalTitle}" (${newPlaylist.tracks.length} lagu) berhasil disimpan.`,
      });
    } catch (err: any) {
      console.error(err);
      toast({
        variant: 'destructive',
        title: 'Gagal Menyimpan Playlist',
        description: err.message || 'Terjadi kesalahan saat menyimpan ke database.',
      });
    } finally {
      setIsSavingYt(false);
    }
  };

  const handleSetActivePlaylist = async (playlist: YoutubePlaylist) => {
    if (!database) return;
    try {
      const updates: Record<string, any> = {
        'settings/music_backsound/config/activePlaylistId': playlist.id,
        'settings/music_backsound/config/updatedAt': Date.now(),
      };
      playlistsList.forEach((p) => {
        updates[`settings/music_backsound/youtube_playlists/${p.id}/isActive`] = p.id === playlist.id;
      });
      await update(ref(database), updates);
      toast({
        title: 'Playlist Utama Diperbarui',
        description: `"${playlist.title}" kini menjadi Playlist YouTube utama.`,
      });
    } catch (err) {
      console.error(err);
      toast({ variant: 'destructive', title: 'Gagal Mengubah Playlist', description: 'Terjadi kesalahan database.' });
    }
  };

  const handleSyncYoutubePlaylist = async (playlist: YoutubePlaylist) => {
    if (!database) return;
    setSyncingYtId(playlist.id);
    try {
      const res = await fetch('/api/youtube/playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: playlist.url }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal menyinkronkan playlist');
      }
      const tracks: YoutubeTrack[] = Array.isArray(data.tracks) ? data.tracks : [];
      await update(ref(database, `settings/music_backsound/youtube_playlists/${playlist.id}`), {
        tracks,
        trackCount: tracks.length,
        thumbnail: data.thumbnail || playlist.thumbnail || '',
        author: data.author || playlist.author || 'YouTube',
        updatedAt: Date.now(),
      });
      toast({
        title: 'Playlist Disinkronkan',
        description: `Berhasil memperbarui ${tracks.length} lagu dari "${playlist.title}".`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Gagal Sinkronisasi',
        description: err.message || 'Tidak dapat memuat ulang playlist dari YouTube.',
      });
    } finally {
      setSyncingYtId(null);
    }
  };

  const handlePreviewYoutubePlaylist = (playlist: YoutubePlaylist, trackIndex?: number) => {
    // Stop uploaded audio preview if running
    if (previewAudioRef.current && playingSongId) {
      previewAudioRef.current.pause();
      setPlayingSongId(null);
    }
    pauseGlobalBacksound();

    const isSamePlaylist = previewingPlaylistId === playlist.id;
    if (isSamePlaylist && trackIndex === undefined) {
      if (ytPreview.isPlaying) {
        ytPreview.pause();
      } else {
        ytPreview.play();
      }
      return;
    }

    if (isSamePlaylist && typeof trackIndex === 'number') {
      const track = playlist.tracks?.[trackIndex];
      ytPreview.playAt(trackIndex, track?.videoId);
      return;
    }

    setPreviewingPlaylistId(playlist.id);
    setExpandedPlaylistIds((prev) => ({ ...prev, [playlist.id]: true }));
    ytPreview.loadPlaylist(playlist.playlistId, {
      isSingleVideo: !!playlist.isSingleVideo,
      startIndex: trackIndex ?? 0,
      autoplay: true,
      loop: loopMode,
      fallbackVideoIds: (playlist.tracks || []).map((t) => t.videoId),
    });
  };

  const handleOpenEditYt = (playlist: YoutubePlaylist) => {
    setEditingYt(playlist);
    setEditYtTitle(playlist.title);
    setEditYtUrl(playlist.url);
    setEditYtActive(playlist.isActive || config?.activePlaylistId === playlist.id);
    setIsEditYtOpen(true);
  };

  const handleSaveEditYt = async () => {
    if (!editingYt || !database) return;
    if (!editYtTitle.trim()) {
      toast({ variant: 'destructive', title: 'Judul Kosong', description: 'Silakan masukkan judul playlist.' });
      return;
    }
    setIsSavingEditYt(true);
    try {
      const updates: Record<string, any> = {
        [`settings/music_backsound/youtube_playlists/${editingYt.id}/title`]: editYtTitle.trim(),
        [`settings/music_backsound/youtube_playlists/${editingYt.id}/updatedAt`]: Date.now(),
      };

      // If URL changed, re-fetch metadata & tracks
      if (editYtUrl.trim() && editYtUrl.trim() !== editingYt.url) {
        const res = await fetch('/api/youtube/playlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: editYtUrl.trim() }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Link YouTube baru tidak valid.');
        }
        const tracks: YoutubeTrack[] = Array.isArray(data.tracks) ? data.tracks : [];
        updates[`settings/music_backsound/youtube_playlists/${editingYt.id}/url`] = data.url;
        updates[`settings/music_backsound/youtube_playlists/${editingYt.id}/playlistId`] = data.playlistId;
        updates[`settings/music_backsound/youtube_playlists/${editingYt.id}/isSingleVideo`] = !!data.isSingleVideo;
        updates[`settings/music_backsound/youtube_playlists/${editingYt.id}/tracks`] = tracks;
        updates[`settings/music_backsound/youtube_playlists/${editingYt.id}/trackCount`] = tracks.length;
        updates[`settings/music_backsound/youtube_playlists/${editingYt.id}/thumbnail`] = data.thumbnail || '';
        updates[`settings/music_backsound/youtube_playlists/${editingYt.id}/author`] = data.author || 'YouTube';
      }

      if (editYtActive) {
        updates['settings/music_backsound/config/activePlaylistId'] = editingYt.id;
        playlistsList.forEach((p) => {
          updates[`settings/music_backsound/youtube_playlists/${p.id}/isActive`] = p.id === editingYt.id;
        });
      }

      await update(ref(database), updates);
      toast({ title: 'Playlist Diperbarui', description: `Perubahan pada "${editYtTitle.trim()}" berhasil disimpan.` });
      setIsEditYtOpen(false);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Gagal Memperbarui', description: err.message || 'Terjadi kesalahan.' });
    } finally {
      setIsSavingEditYt(false);
    }
  };

  const handleOpenDeleteYt = (playlist: YoutubePlaylist) => {
    setDeletingYt(playlist);
    setIsDeleteYtOpen(true);
  };

  const handleConfirmDeleteYt = async () => {
    if (!deletingYt || !database) return;
    setIsDeletingYt(true);
    try {
      if (previewingPlaylistId === deletingYt.id) {
        ytPreview.stop();
        setPreviewingPlaylistId(null);
      }

      await remove(ref(database, `settings/music_backsound/youtube_playlists/${deletingYt.id}`));

      const remaining = playlistsList.filter((p) => p.id !== deletingYt.id);
      if (deletingYt.isActive || config?.activePlaylistId === deletingYt.id) {
        if (remaining.length > 0) {
          const nextActive = remaining[0];
          await update(ref(database), {
            'settings/music_backsound/config/activePlaylistId': nextActive.id,
            [`settings/music_backsound/youtube_playlists/${nextActive.id}/isActive`]: true,
          });
        } else {
          const fallbackUpdates: Record<string, any> = {
            'settings/music_backsound/config/activePlaylistId': null,
          };
          if (config?.sourceType === 'youtube' && songsList.length > 0) {
            fallbackUpdates['settings/music_backsound/config/sourceType'] = 'upload';
          }
          await update(ref(database), fallbackUpdates);
        }
      }

      toast({ title: 'Playlist Dihapus', description: `Playlist "${deletingYt.title}" berhasil dihapus.` });
      setIsDeleteYtOpen(false);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Gagal Menghapus', description: err.message || 'Terjadi kesalahan.' });
    } finally {
      setIsDeletingYt(false);
    }
  };

  // ==================== UPLOADED SONGS HANDLERS ====================

  // Play / Pause Song Preview
  const handleTogglePlayPreview = async (song: BacksoundSong) => {
    if (!previewAudioRef.current || !database) return;

    if (previewingPlaylistId) {
      ytPreview.pause();
      setPreviewingPlaylistId(null);
    }
    pauseGlobalBacksound();

    if (playingSongId === song.id) {
      previewAudioRef.current.pause();
      setPlayingSongId(null);
      return;
    }

    try {
      setLoadingAudioId(song.id);

      let blobUrl = audioBlobUrlCache[song.id];
      if (!blobUrl) {
        const chunksSnap = await get(ref(database, `settings/music_backsound/song_chunks/${song.id}`));
        if (!chunksSnap.exists()) {
          toast({
            variant: 'destructive',
            title: 'Berkas Tidak Ditemukan',
            description: 'Data audio lagu ini tidak ditemukan.',
          });
          setLoadingAudioId(null);
          return;
        }

        const rawChunks = chunksSnap.val();
        const chunkArr: string[] = Array.isArray(rawChunks)
          ? rawChunks
          : Object.keys(rawChunks)
              .sort((a, b) => Number(a) - Number(b))
              .map((k) => rawChunks[k]);

        blobUrl = chunksToBlobUrl(chunkArr, song.mimeType || 'audio/mpeg');
        if (blobUrl) {
          audioBlobUrlCache[song.id] = blobUrl;
        }
      }

      if (!blobUrl) {
        toast({
          variant: 'destructive',
          title: 'Gagal Memuat Audio',
          description: 'Format berkas audio tidak dapat diuraikan.',
        });
        setLoadingAudioId(null);
        return;
      }

      previewAudioRef.current.src = blobUrl;
      previewAudioRef.current.volume = Math.max(0, Math.min(1, volume / 100));
      await previewAudioRef.current.play();

      setPlayingSongId(song.id);
      setPreviewDuration(song.duration || 0);
    } catch (err) {
      console.error('Play error:', err);
      toast({
        variant: 'destructive',
        title: 'Gagal Memutar Audio',
        description: 'Browser membatasi pemutaran berkas audio ini.',
      });
    } finally {
      setLoadingAudioId(null);
    }
  };

  // Set Active Song
  const handleSetActiveSong = async (song: BacksoundSong) => {
    if (!database) return;
    try {
      const updates: Record<string, any> = {};
      updates['settings/music_backsound/config/activeSongId'] = song.id;

      songsList.forEach((s) => {
        updates[`settings/music_backsound/songs/${s.id}/isActive`] = s.id === song.id;
      });

      await update(ref(database), updates);
      toast({
        title: 'Backsound Utama Diperbarui',
        description: `"${song.title}" kini menjadi musik backsound upload utama.`,
      });
    } catch (err) {
      console.error(err);
      toast({
        variant: 'destructive',
        title: 'Gagal Mengubah Lagu',
        description: 'Terjadi kesalahan saat memperbarui database.',
      });
    }
  };

  // Handle Upload New Song
  const handleStartUpload = () => {
    if (songsList.length >= 3) {
      toast({
        variant: 'destructive',
        title: 'Batas Maksimal 3 Lagu',
        description:
          'Banyaknya music backsound yang bisa diunggah adalah maksimal 3 lagu. Silakan hapus lagu yang sudah ada terlebih dahulu.',
      });
      return;
    }
    setUploadTitle('');
    setSelectedFile(null);
    setUploadProgress(0);
    setUploadStatusText('');
    setIsUploadModalOpen(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const MAX_SIZE_MB = 10;
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: 'Ukuran Terlalu Besar',
        description: `Ukuran file ${(file.size / (1024 * 1024)).toFixed(1)} MB melebihi batas maksimal ${MAX_SIZE_MB} MB.`,
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setSelectedFile(file);
    if (!uploadTitle.trim()) {
      const nameWithoutExt = file.name.replace(/\.[^/.]+$/, '');
      setUploadTitle(nameWithoutExt);
    }
  };

  const handleSaveUpload = async () => {
    if (!selectedFile) {
      toast({
        variant: 'destructive',
        title: 'Pilih Berkas Audio',
        description: 'Silakan pilih file MP3, WAV, atau OGG terlebih dahulu.',
      });
      return;
    }
    if (!uploadTitle.trim()) {
      toast({ variant: 'destructive', title: 'Judul Lagu Kosong', description: 'Silakan isi judul lagu.' });
      return;
    }
    if (songsList.length >= 3) {
      toast({
        variant: 'destructive',
        title: 'Batas Maksimal 3 Lagu',
        description: 'Tidak dapat mengunggah lebih dari 3 lagu.',
      });
      return;
    }
    if (!database) return;

    setIsUploading(true);
    setUploadProgress(10);
    setUploadStatusText('Membaca durasi dan berkas audio...');

    try {
      const duration = await getAudioDuration(selectedFile);
      setUploadProgress(25);
      setUploadStatusText('Mengonversi berkas audio...');

      const base64Data = await fileToBase64(selectedFile);
      setUploadProgress(40);
      setUploadStatusText('Membagi berkas audio menjadi bagian aman...');

      const chunks = splitBase64IntoChunks(base64Data);
      const songId = `song_${Date.now()}`;

      setUploadStatusText(`Mengunggah 0/${chunks.length} bagian ke database...`);
      for (let i = 0; i < chunks.length; i++) {
        await set(ref(database, `settings/music_backsound/song_chunks/${songId}/${i}`), chunks[i]);
        const progress = Math.min(95, Math.round(40 + ((i + 1) / chunks.length) * 50));
        setUploadProgress(progress);
        setUploadStatusText(`Mengunggah bagian ${i + 1} dari ${chunks.length}...`);
      }

      const isFirstSong = songsList.length === 0;

      const newSong: BacksoundSong = {
        id: songId,
        title: uploadTitle.trim(),
        fileName: selectedFile.name,
        fileSize: selectedFile.size,
        mimeType: selectedFile.type || 'audio/mpeg',
        duration,
        totalChunks: chunks.length,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isActive: isFirstSong,
      };

      const updates: Record<string, any> = {};
      updates[`settings/music_backsound/songs/${songId}`] = newSong;
      if (isFirstSong) {
        updates['settings/music_backsound/config/activeSongId'] = songId;
      }

      await update(ref(database), updates);

      const blobUrl = chunksToBlobUrl(chunks, newSong.mimeType);
      if (blobUrl) {
        audioBlobUrlCache[songId] = blobUrl;
      }

      setUploadProgress(100);
      setUploadStatusText('Selesai!');
      toast({
        title: 'Lagu Berhasil Diunggah',
        description: `Lagu "${newSong.title}" berhasil ditambahkan ke daftar backsound.`,
      });
      setIsUploadModalOpen(false);
    } catch (err: any) {
      console.error('Upload error:', err);
      toast({
        variant: 'destructive',
        title: 'Gagal Mengunggah',
        description: err.message || 'Terjadi kesalahan saat mengunggah lagu.',
      });
    } finally {
      setIsUploading(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (song: BacksoundSong) => {
    setEditingSong(song);
    setEditTitle(song.title);
    setIsEditActive(song.isActive);
    setEditFile(null);
    setIsEditModalOpen(true);
  };

  // Save Edit Song
  const handleSaveEdit = async () => {
    if (!editingSong || !database) return;
    if (!editTitle.trim()) {
      toast({ variant: 'destructive', title: 'Judul Lagu Kosong', description: 'Silakan masukkan judul lagu.' });
      return;
    }

    setIsSavingEdit(true);
    try {
      const updates: Record<string, any> = {
        [`settings/music_backsound/songs/${editingSong.id}/title`]: editTitle.trim(),
        [`settings/music_backsound/songs/${editingSong.id}/updatedAt`]: Date.now(),
      };

      if (editFile) {
        const duration = await getAudioDuration(editFile);
        const base64Data = await fileToBase64(editFile);
        const chunks = splitBase64IntoChunks(base64Data);

        await remove(ref(database, `settings/music_backsound/song_chunks/${editingSong.id}`));
        for (let i = 0; i < chunks.length; i++) {
          await set(ref(database, `settings/music_backsound/song_chunks/${editingSong.id}/${i}`), chunks[i]);
        }

        updates[`settings/music_backsound/songs/${editingSong.id}/fileName`] = editFile.name;
        updates[`settings/music_backsound/songs/${editingSong.id}/fileSize`] = editFile.size;
        updates[`settings/music_backsound/songs/${editingSong.id}/mimeType`] = editFile.type || 'audio/mpeg';
        updates[`settings/music_backsound/songs/${editingSong.id}/duration`] = duration;
        updates[`settings/music_backsound/songs/${editingSong.id}/totalChunks`] = chunks.length;

        delete audioBlobUrlCache[editingSong.id];
        const newBlobUrl = chunksToBlobUrl(chunks, editFile.type || 'audio/mpeg');
        if (newBlobUrl) audioBlobUrlCache[editingSong.id] = newBlobUrl;
      }

      if (isEditActive && !editingSong.isActive) {
        updates['settings/music_backsound/config/activeSongId'] = editingSong.id;
        songsList.forEach((s) => {
          updates[`settings/music_backsound/songs/${s.id}/isActive`] = s.id === editingSong.id;
        });
      }

      await update(ref(database), updates);

      toast({
        title: 'Lagu Berhasil Diperbarui',
        description: `Perubahan pada "${editTitle.trim()}" telah disimpan.`,
      });
      setIsEditModalOpen(false);
    } catch (err: any) {
      console.error(err);
      toast({ variant: 'destructive', title: 'Gagal Memperbarui', description: err.message || 'Terjadi kesalahan.' });
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Open Delete Confirm
  const handleOpenDelete = (song: BacksoundSong) => {
    setDeletingSong(song);
    setIsDeleteDialogOpen(true);
  };

  // Confirm Delete Song
  const handleConfirmDelete = async () => {
    if (!deletingSong || !database) return;
    setIsDeleting(true);

    try {
      if (playingSongId === deletingSong.id && previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = '';
        setPlayingSongId(null);
      }

      await remove(ref(database, `settings/music_backsound/songs/${deletingSong.id}`));
      await remove(ref(database, `settings/music_backsound/song_chunks/${deletingSong.id}`));

      delete audioBlobUrlCache[deletingSong.id];

      const remaining = songsList.filter((s) => s.id !== deletingSong.id);
      if (deletingSong.isActive || config?.activeSongId === deletingSong.id) {
        if (remaining.length > 0) {
          const nextActive = remaining[0];
          await update(ref(database), {
            'settings/music_backsound/config/activeSongId': nextActive.id,
            [`settings/music_backsound/songs/${nextActive.id}/isActive`]: true,
          });
        } else {
          await update(ref(database), {
            'settings/music_backsound/config/activeSongId': null,
          });
        }
      }

      toast({
        title: 'Lagu Dihapus',
        description: `Lagu "${deletingSong.title}" berhasil dihapus dari daftar backsound.`,
      });
      setIsDeleteDialogOpen(false);
    } catch (err: any) {
      console.error(err);
      toast({
        variant: 'destructive',
        title: 'Gagal Menghapus',
        description: err.message || 'Terjadi kesalahan saat menghapus lagu.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Quick Preset Sample Generator
  const handleLoadSampleSong = async () => {
    if (songsList.length >= 3) {
      toast({
        variant: 'destructive',
        title: 'Batas Maksimal 3 Lagu',
        description: 'Hapus salah satu lagu terlebih dahulu.',
      });
      return;
    }
    if (!database) return;

    setIsGeneratingSample(true);
    try {
      const sample = generateSampleAmbientTone();
      const chunks = splitBase64IntoChunks(sample.base64);
      const songId = `song_sample_${Date.now()}`;

      for (let i = 0; i < chunks.length; i++) {
        await set(ref(database, `settings/music_backsound/song_chunks/${songId}/${i}`), chunks[i]);
      }

      const isFirst = songsList.length === 0;
      const newSong: BacksoundSong = {
        id: songId,
        title: `Harmoni Ambient UMKM #${songsList.length + 1}`,
        fileName: 'harmoni-ambient-preset.wav',
        fileSize: Math.round(sample.base64.length * 0.75),
        mimeType: sample.mimeType,
        duration: sample.duration,
        totalChunks: chunks.length,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isActive: isFirst,
      };

      const updates: Record<string, any> = {};
      updates[`settings/music_backsound/songs/${songId}`] = newSong;
      if (isFirst) {
        updates['settings/music_backsound/config/activeSongId'] = songId;
      }
      await update(ref(database), updates);

      toast({
        title: 'Contoh Lagu Berhasil Dimuat',
        description: `"${newSong.title}" kini siap digunakan dan dapat diputar.`,
      });
    } catch (err: any) {
      console.error(err);
      toast({ variant: 'destructive', title: 'Gagal Memuat Contoh', description: err.message || 'Terjadi kesalahan.' });
    } finally {
      setIsGeneratingSample(false);
    }
  };

  if (isAdminLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm font-semibold text-slate-500">Memverifikasi hak akses Administrator...</p>
      </div>
    );
  }

  if (!isAdmin) {
    return null;
  }

  const isMaxSongs = songsList.length >= 3;

  return (
    <div className="space-y-6 pb-20 max-w-5xl mx-auto">
      {/* Offscreen YouTube Preview Container (persistent DOM node) */}
      <div
        ref={ytPreviewContainerRef}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-[240px] h-[135px] opacity-0 pointer-events-none overflow-hidden"
      />

      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b5a48] via-[#124236] to-[#082a22] text-white p-6 sm:p-8 shadow-xl border border-emerald-500/20">
        <div className="absolute -right-8 -bottom-8 w-44 h-44 rounded-full bg-emerald-400/10 blur-2xl pointer-events-none" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-emerald-400/20 text-emerald-200 border-emerald-400/40 text-xs font-bold px-3 py-1 flex items-center gap-1.5 backdrop-blur-md">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Role: Administrator</span>
              </Badge>
              <Badge
                className={cn(
                  'text-xs font-bold px-3 py-1 flex items-center gap-1.5',
                  isEnabled ? 'bg-emerald-500 text-white' : 'bg-slate-700/80 text-slate-300'
                )}
              >
                <Radio className="w-3 h-3" />
                <span>{isEnabled ? 'Backsound Aktif' : 'Backsound Dinonaktifkan'}</span>
              </Badge>
              <Badge
                className={cn(
                  'text-xs font-bold px-3 py-1 flex items-center gap-1.5',
                  sourceType === 'youtube' ? 'bg-rose-500/90 text-white' : 'bg-teal-600/90 text-white'
                )}
              >
                {sourceType === 'youtube' ? (
                  <>
                    <Youtube className="w-3.5 h-3.5" />
                    <span>Default: Playlist YouTube</span>
                  </>
                ) : (
                  <>
                    <FileAudio className="w-3.5 h-3.5" />
                    <span>Default: Musik Upload</span>
                  </>
                )}
              </Badge>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-2.5">
              <Disc3 className="w-8 h-8 text-emerald-300 animate-spin" style={{ animationDuration: '6s' }} />
              <span>Music Backsound</span>
            </h1>
            <p className="text-sm text-emerald-100/80 max-w-2xl leading-relaxed">
              Kelola playlist YouTube maupun file musik upload, atur volume secara realtime, dan pilih sumber pemutaran bawaan. Petugas lain dapat memilih sumber & memutar playlist langsung melalui Topbar Menu.
            </p>
          </div>

          {/* Quick Counter Card */}
          <div className="bg-white/10 dark:bg-black/20 backdrop-blur-md border border-white/15 rounded-2xl p-4 shrink-0 flex sm:flex-col items-center justify-between sm:justify-center text-center gap-2 min-w-[155px]">
            <div className="text-left sm:text-center">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 block">
                Koleksi Backsound
              </span>
              <span className="text-xl font-black text-white block mt-0.5">
                {playlistsList.length} <span className="text-xs font-semibold text-rose-200">Playlist YT</span>
              </span>
              <span className="text-sm font-bold text-emerald-100 block">
                {songsList.length} / 3 <span className="text-xs font-medium text-emerald-200">Lagu Upload</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Realtime Volume & Global Controls Card */}
      <Card className="border-slate-200/80 dark:border-slate-800 shadow-md">
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Volume2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span>Pengaturan Sumber Default & Volume Realtime</span>
              </CardTitle>
              <CardDescription className="text-xs text-slate-500 mt-1">
                Hanya Administrator yang dapat mengatur playlist & konfigurasi bawaan aplikasi ini.
              </CardDescription>
            </div>

            <div className="flex items-center gap-2">
              <Label htmlFor="master-switch" className="text-xs font-bold text-slate-700 dark:text-slate-300 hidden sm:inline">
                {isEnabled ? 'Musik Aktif' : 'Musik Mati'}
              </Label>
              <Switch
                id="master-switch"
                checked={isEnabled}
                onCheckedChange={handleToggleEnabled}
                className="data-[state=checked]:bg-emerald-600"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Default Source Selector */}
          <div className="space-y-2.5">
            <Label className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
              Sumber Pemutaran Bawaan (Default)
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleChangeSourceType('youtube')}
                className={cn(
                  'flex items-center gap-3.5 p-4 rounded-2xl border-2 text-left transition-all active:scale-[0.99]',
                  sourceType === 'youtube'
                    ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/25 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                )}
              >
                <div
                  className={cn(
                    'w-11 h-11 rounded-xl flex items-center justify-center shrink-0',
                    sourceType === 'youtube'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  )}
                >
                  <Youtube className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                      Playlist YouTube
                    </span>
                    {sourceType === 'youtube' && (
                      <Badge className="bg-rose-600 text-white text-[10px] font-bold">Aktif</Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    Putar playlist lagu langsung dari link YouTube ({playlistsList.length} playlist tersimpan).
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleChangeSourceType('upload')}
                className={cn(
                  'flex items-center gap-3.5 p-4 rounded-2xl border-2 text-left transition-all active:scale-[0.99]',
                  sourceType === 'upload'
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/25 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                )}
              >
                <div
                  className={cn(
                    'w-11 h-11 rounded-xl flex items-center justify-center shrink-0',
                    sourceType === 'upload'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  )}
                >
                  <FileAudio className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                      Musik Upload Lokal
                    </span>
                    {sourceType === 'upload' && (
                      <Badge className="bg-emerald-600 text-white text-[10px] font-bold">Aktif</Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    Putar file MP3/WAV/OGG yang diunggah ke database ({songsList.length}/3 lagu).
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Realtime Slider */}
          <div className="space-y-3 bg-slate-50 dark:bg-slate-800/40 p-4 sm:p-5 rounded-2xl border border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-bold text-sm">
                {volume === 0 ? (
                  <VolumeX className="w-5 h-5 text-rose-500" />
                ) : volume < 50 ? (
                  <Volume1 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Volume2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>Volume Backsound Global</span>
              </div>
              <span className="text-base font-black px-3 py-1 rounded-xl bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 border border-slate-200 dark:border-slate-700 shadow-2xs font-mono">
                {volume}%
              </span>
            </div>

            <Slider
              value={[volume]}
              min={0}
              max={100}
              step={1}
              onValueChange={(vals) => handleVolumeChange(vals[0] ?? 50)}
              className="py-2 cursor-pointer"
            />

            {/* Volume Presets */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
              <span className="text-[11px] font-semibold text-slate-400">Pilihan Cepat:</span>
              <div className="flex items-center gap-1.5">
                {[
                  { label: 'Mute (0%)', val: 0 },
                  { label: '25%', val: 25 },
                  { label: '50%', val: 50 },
                  { label: '75%', val: 75 },
                  { label: '100%', val: 100 },
                ].map((item) => (
                  <button
                    key={item.val}
                    type="button"
                    onClick={() => handleVolumeChange(item.val)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-xs font-bold transition-all active:scale-95',
                      volume === item.val
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Autoplay on Login & Loop Mode Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="space-y-0.5 pr-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                  Putar Otomatis Saat Login
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block leading-tight">
                  Backsound langsung aktif saat pengguna berhasil login ke aplikasi.
                </span>
              </div>
              <Switch
                checked={autoplayOnLogin}
                onCheckedChange={handleToggleAutoplay}
                className="data-[state=checked]:bg-emerald-600 shrink-0"
              />
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="space-y-0.5 pr-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                  Ulangi Lagu / Playlist (Looping)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block leading-tight">
                  Memutar lagu atau playlist terus menerus secara otomatis.
                </span>
              </div>
              <Switch
                checked={loopMode}
                onCheckedChange={handleToggleLoop}
                className="data-[state=checked]:bg-emerald-600 shrink-0"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabs: YouTube Playlist vs Upload Music */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'youtube' | 'upload')} className="space-y-5">
        <TabsList className="grid w-full grid-cols-2 h-12 rounded-2xl p-1 bg-slate-100 dark:bg-slate-800/80">
          <TabsTrigger
            value="youtube"
            className="rounded-xl font-extrabold text-xs sm:text-sm gap-2 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-rose-600 dark:data-[state=active]:text-rose-400 data-[state=active]:shadow-sm"
          >
            <Youtube className="w-4 h-4" />
            <span>Playlist YouTube</span>
            <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">
              {playlistsList.length}
            </Badge>
          </TabsTrigger>

          <TabsTrigger
            value="upload"
            className="rounded-xl font-extrabold text-xs sm:text-sm gap-2 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 data-[state=active]:text-emerald-700 dark:data-[state=active]:text-emerald-400 data-[state=active]:shadow-sm"
          >
            <FileAudio className="w-4 h-4" />
            <span>Musik Upload</span>
            <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">
              {songsList.length}/3
            </Badge>
          </TabsTrigger>
        </TabsList>

        {/* ==================== TAB 1: PLAYLIST YOUTUBE ==================== */}
        <TabsContent value="youtube" className="space-y-5">
          {/* Add YouTube Playlist Card */}
          <Card className="border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
            <CardHeader className="pb-3 bg-gradient-to-r from-rose-50/80 to-white dark:from-rose-950/20 dark:to-slate-900 border-b border-slate-100 dark:border-slate-800">
              <CardTitle className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span>Tambah Link Playlist YouTube</span>
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Tempelkan link playlist YouTube (contoh: <code className="text-[11px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">https://www.youtube.com/playlist?list=PL...</code>), lalu muat daftar lagu secara otomatis.
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <Input
                  value={ytInputUrl}
                  onChange={(e) => setYtInputUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleFetchYoutubePreview();
                    }
                  }}
                  placeholder="https://www.youtube.com/playlist?list=PL..."
                  disabled={isFetchingYt || isSavingYt}
                  className="rounded-xl text-xs h-10 flex-1"
                />
                <Button
                  type="button"
                  onClick={handleFetchYoutubePreview}
                  disabled={isFetchingYt || !ytInputUrl.trim()}
                  className="rounded-xl font-bold text-xs h-10 px-4 bg-rose-600 hover:bg-rose-700 text-white gap-1.5 shrink-0"
                >
                  {isFetchingYt ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ListMusic className="w-4 h-4" />
                  )}
                  <span>{isFetchingYt ? 'Mengambil Playlist...' : 'Ambil Info Playlist'}</span>
                </Button>
              </div>

              {/* Fetched Preview Panel */}
              {fetchedYtPreview && (
                <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/15 p-4 space-y-4 animate-in fade-in duration-200">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {fetchedYtPreview.thumbnail ? (
                        <img
                          src={fetchedYtPreview.thumbnail}
                          alt={fetchedYtPreview.title}
                          className="w-16 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-12 rounded-xl bg-rose-100 dark:bg-rose-900/50 text-rose-600 flex items-center justify-center shrink-0">
                          <Youtube className="w-6 h-6" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Badge className="bg-rose-600 text-white text-[10px] font-bold">
                            {fetchedYtPreview.tracks.length} Lagu Ditemukan
                          </Badge>
                          <span className="text-[11px] text-slate-500 truncate">{fetchedYtPreview.author}</span>
                        </div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate mt-1">
                          {fetchedYtPreview.title}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="yt-custom-title" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Nama Tampilan Playlist <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      id="yt-custom-title"
                      value={customYtTitle}
                      onChange={(e) => setCustomYtTitle(e.target.value)}
                      placeholder="Masukkan judul playlist untuk ditampilkan di Topbar..."
                      className="rounded-xl text-xs bg-white dark:bg-slate-900"
                    />
                  </div>

                  {fetchedYtPreview.tracks.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
                        Daftar Lagu ({fetchedYtPreview.tracks.length}):
                      </span>
                      <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800/70">
                        {fetchedYtPreview.tracks.map((track, i) => (
                          <div key={`${track.videoId}-${i}`} className="flex items-center gap-2.5 px-3 py-2 text-xs">
                            <span className="text-[10px] font-mono text-slate-400 w-5 shrink-0">{i + 1}.</span>
                            {track.thumbnail && (
                              <img
                                src={track.thumbnail}
                                alt={track.title}
                                className="w-8 h-6 rounded object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">{track.title}</p>
                              {track.author && (
                                <p className="text-[10px] text-slate-400 truncate">{track.author}</p>
                              )}
                            </div>
                            {track.durationText && (
                              <span className="text-[10px] font-mono text-slate-400 shrink-0">{track.durationText}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setFetchedYtPreview(null)}
                      disabled={isSavingYt}
                      className="rounded-xl text-xs font-bold"
                    >
                      Batal
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleSaveYoutubePlaylist}
                      disabled={isSavingYt || !customYtTitle.trim()}
                      className="rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                    >
                      {isSavingYt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>Simpan ke Daftar Playlist</span>
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Saved YouTube Playlists List */}
          {playlistsList.length === 0 ? (
            <Card className="border-dashed border-2 border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/20 text-center py-12 px-4 rounded-3xl">
              <div className="max-w-md mx-auto space-y-3">
                <div className="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto shadow-inner">
                  <Youtube className="w-8 h-8" />
                </div>
                <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">
                  Belum Ada Playlist YouTube
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Masukkan link playlist YouTube di kotak di atas, klik &quot;Ambil Info Playlist&quot;, lalu simpan agar petugas dapat memilih dan memutarnya dari Topbar Menu.
                </p>
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {playlistsList.map((playlist, idx) => {
                const isPrimaryActive = playlist.isActive || config?.activePlaylistId === playlist.id;
                const isPreviewingThis = previewingPlaylistId === playlist.id;
                const isPlayingThis = isPreviewingThis && ytPreview.isPlaying;
                const isExpanded = expandedPlaylistIds[playlist.id] ?? isPrimaryActive;
                const tracks = playlist.tracks || [];

                return (
                  <Card
                    key={playlist.id}
                    className={cn(
                      'overflow-hidden rounded-3xl border transition-all shadow-sm',
                      isPrimaryActive
                        ? 'border-rose-500/60 dark:border-rose-500/40 bg-gradient-to-b from-rose-50/30 to-white dark:from-rose-950/15 dark:to-slate-900 ring-2 ring-rose-500/15'
                        : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900'
                    )}
                  >
                    <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80">
                      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                        <div className="relative w-16 h-12 rounded-xl overflow-hidden bg-rose-100 dark:bg-rose-950/60 flex items-center justify-center shrink-0 border border-slate-200/70 dark:border-slate-700">
                          {playlist.thumbnail ? (
                            <img src={playlist.thumbnail} alt={playlist.title} className="w-full h-full object-cover" />
                          ) : (
                            <Youtube className="w-6 h-6 text-rose-600" />
                          )}
                          {isPlayingThis && (
                            <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                              <div className="flex items-end gap-0.5 h-3.5">
                                <span className="w-1 bg-white rounded-full animate-bounce [animation-delay:-0.3s] h-2" />
                                <span className="w-1 bg-white rounded-full animate-bounce [animation-delay:-0.15s] h-3.5" />
                                <span className="w-1 bg-white rounded-full animate-bounce [animation-delay:-0.45s] h-2.5" />
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                              Playlist #{idx + 1}
                            </span>
                            {isPrimaryActive && (
                              <Badge className="bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold px-2 py-0">
                                <CheckCircle2 className="w-2.5 h-2.5 mr-1" />
                                Playlist Utama
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-[10px] font-bold">
                              {tracks.length} Lagu
                            </Badge>
                          </div>
                          <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate mt-0.5">
                            {playlist.title}
                          </h3>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="truncate">{playlist.author || 'YouTube'}</span>
                            <span>•</span>
                            <a
                              href={playlist.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline shrink-0 font-semibold"
                            >
                              <span>Buka YouTube</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      </div>

                      {/* Playlist Controls */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handlePreviewYoutubePlaylist(playlist)}
                          className={cn(
                            'rounded-xl font-bold text-xs h-8 gap-1.5',
                            isPlayingThis
                              ? 'bg-rose-600 hover:bg-rose-700 text-white'
                              : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90'
                          )}
                        >
                          {isPlayingThis ? (
                            <>
                              <Pause className="w-3.5 h-3.5 fill-current" />
                              <span>Jeda</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              <span>Putar Preview</span>
                            </>
                          )}
                        </Button>

                        {isPreviewingThis && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => ytPreview.prev()}
                              className="rounded-xl h-8 w-8 p-0"
                              title="Lagu Sebelumnya"
                            >
                              <SkipBack className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => ytPreview.next()}
                              className="rounded-xl h-8 w-8 p-0"
                              title="Lagu Berikutnya"
                            >
                              <SkipForward className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}

                        {!isPrimaryActive && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleSetActivePlaylist(playlist)}
                            className="rounded-xl text-[11px] font-bold h-8 border-rose-500/40 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Check className="w-3.5 h-3.5 mr-1" />
                            <span>Pilih Utama</span>
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleSyncYoutubePlaylist(playlist)}
                          disabled={syncingYtId === playlist.id}
                          className="rounded-xl h-8 px-2.5 text-xs font-bold"
                          title="Sinkronkan ulang daftar lagu dari YouTube"
                        >
                          <RefreshCw className={cn('w-3.5 h-3.5', syncingYtId === playlist.id && 'animate-spin')} />
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenEditYt(playlist)}
                          className="rounded-xl h-8 px-2.5 text-xs font-bold"
                          title="Edit Playlist"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenDeleteYt(playlist)}
                          className="rounded-xl h-8 px-2.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-rose-200 dark:border-rose-900/60"
                          title="Hapus Playlist"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Active Preview Status Banner */}
                    {isPreviewingThis && (
                      <div className="px-5 py-2.5 bg-rose-50/70 dark:bg-rose-950/20 border-b border-rose-100 dark:border-rose-900/40 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                          <span className="font-bold text-rose-800 dark:text-rose-200 truncate">
                            {ytPreview.currentTitle ||
                              tracks[ytPreview.currentIndex]?.title ||
                              'Memuat lagu YouTube...'}
                          </span>
                        </div>
                        {ytPreview.errorMessage ? (
                          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1 shrink-0">
                            <AlertCircle className="w-3.5 h-3.5" />
                            {ytPreview.errorMessage}
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] text-rose-700 dark:text-rose-300 shrink-0">
                            {formatDuration(ytPreview.currentTime)} / {formatDuration(ytPreview.duration)}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Track List Accordion Toggle & Body */}
                    <div className="bg-slate-50/40 dark:bg-slate-900/40">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPlaylistIds((prev) => ({
                            ...prev,
                            [playlist.id]: !isExpanded,
                          }))
                        }
                        className="w-full px-5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <ListMusic className="w-3.5 h-3.5 text-rose-500" />
                          <span>Daftar Lagu dalam Playlist ({tracks.length})</span>
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {isExpanded ? 'Sembunyikan' : 'Tampilkan'}
                        </span>
                      </button>

                      {isExpanded && tracks.length > 0 && (
                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70 border-t border-slate-100 dark:border-slate-800/80">
                          {tracks.map((track, tIdx) => {
                            const isCurrentTrack =
                              isPreviewingThis &&
                              (ytPreview.currentVideoId === track.videoId || ytPreview.currentIndex === tIdx);
                            return (
                              <button
                                key={`${track.videoId}-${tIdx}`}
                                type="button"
                                onClick={() => handlePreviewYoutubePlaylist(playlist, tIdx)}
                                className={cn(
                                  'w-full flex items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-rose-50/50 dark:hover:bg-rose-950/20',
                                  isCurrentTrack && 'bg-rose-50/80 dark:bg-rose-950/30'
                                )}
                              >
                                <div className="w-6 text-center shrink-0">
                                  {isCurrentTrack && ytPreview.isPlaying ? (
                                    <div className="flex items-end justify-center gap-0.5 h-3">
                                      <span className="w-0.5 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.3s] h-2" />
                                      <span className="w-0.5 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.15s] h-3" />
                                      <span className="w-0.5 bg-rose-500 rounded-full animate-bounce [animation-delay:-0.45s] h-1.5" />
                                    </div>
                                  ) : (
                                    <span className="text-[11px] font-mono text-slate-400">{tIdx + 1}</span>
                                  )}
                                </div>
                                {track.thumbnail && (
                                  <img
                                    src={track.thumbnail}
                                    alt={track.title}
                                    className="w-10 h-7 rounded-md object-cover shrink-0 border border-slate-200/70 dark:border-slate-700"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={cn(
                                      'text-xs font-bold truncate',
                                      isCurrentTrack
                                        ? 'text-rose-700 dark:text-rose-300'
                                        : 'text-slate-800 dark:text-slate-100'
                                    )}
                                  >
                                    {track.title}
                                  </p>
                                  {track.author && (
                                    <p className="text-[10px] text-slate-400 truncate">{track.author}</p>
                                  )}
                                </div>
                                {track.durationText && (
                                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                    {track.durationText}
                                  </span>
                                )}
                                <Play className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ==================== TAB 2: MUSIK UPLOAD (MAX 3) ==================== */}
        <TabsContent value="upload" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Music className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <span>Daftar Lagu Upload (Maksimal 3 Lagu)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Kelola hingga 3 lagu backsound MP3/WAV/OGG yang disimpan di database aplikasi.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {songsList.length === 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLoadSampleSong}
                  disabled={isGeneratingSample}
                  className="rounded-xl font-bold text-xs gap-1.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                >
                  {isGeneratingSample ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Muat Contoh Lagu</span>
                </Button>
              )}

              <Button
                onClick={handleStartUpload}
                disabled={isMaxSongs}
                className={cn(
                  'rounded-xl font-bold text-xs gap-1.5 shadow-sm active:scale-95 transition-all',
                  isMaxSongs
                    ? 'opacity-60 cursor-not-allowed bg-slate-300 dark:bg-slate-800 text-slate-500'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                )}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isMaxSongs ? 'Batas 3 Lagu Penuh' : 'Upload Lagu Baru'}</span>
              </Button>
            </div>
          </div>

          {songsList.length === 0 && (
            <Card className="border-dashed border-2 border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/20 text-center py-12 px-4 rounded-3xl">
              <div className="max-w-md mx-auto space-y-4">
                <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-inner">
                  <FileAudio className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-100">
                    Belum Ada Lagu Upload
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Silakan upload file musik backsound berformat MP3, WAV, atau OGG (maksimal 3 lagu). Anda juga dapat memuat contoh lagu bawaan langsung untuk mencoba.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <Button
                    onClick={handleLoadSampleSong}
                    disabled={isGeneratingSample}
                    variant="outline"
                    className="rounded-xl font-bold text-xs gap-1.5 border-emerald-500/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                  >
                    {isGeneratingSample ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Gunakan Contoh Lagu Bawaan</span>
                  </Button>

                  <Button
                    onClick={handleStartUpload}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Berkas Audio</span>
                  </Button>
                </div>
              </div>
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {songsList.map((song, idx) => {
              const isPlayingThis = playingSongId === song.id;
              const isLoadingThis = loadingAudioId === song.id;
              const isPrimaryActive = song.isActive || config?.activeSongId === song.id;

              return (
                <Card
                  key={song.id}
                  className={cn(
                    'relative overflow-hidden transition-all duration-200 border rounded-3xl flex flex-col justify-between shadow-sm',
                    isPrimaryActive
                      ? 'border-emerald-500/60 dark:border-emerald-500/40 bg-gradient-to-b from-emerald-50/40 to-white dark:from-emerald-950/20 dark:to-slate-900 ring-2 ring-emerald-500/20'
                      : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                  )}
                >
                  <div>
                    <div className="p-4 pb-3 flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80">
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                        Lagu #{idx + 1}
                      </span>

                      {isPrimaryActive ? (
                        <Badge className="bg-emerald-500 hover:bg-emerald-600 text-white text-[10px] font-extrabold px-2.5 py-0.5 flex items-center gap-1 shadow-xs">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Backsound Utama</span>
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          Cadangan
                        </Badge>
                      )}
                    </div>

                    <div className="p-5 space-y-4">
                      <div className="flex items-start gap-3">
                        <div
                          className={cn(
                            'w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-md transition-transform duration-300',
                            isPlayingThis
                              ? 'bg-gradient-to-tr from-emerald-600 to-teal-400 text-white shadow-emerald-500/30 rotate-12 scale-105'
                              : isPrimaryActive
                                ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                          )}
                        >
                          <Disc3
                            className={cn('w-6 h-6', isPlayingThis && 'animate-spin')}
                            style={{ animationDuration: '4s' }}
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <h4 className="font-extrabold text-sm text-slate-900 dark:text-white truncate" title={song.title}>
                            {song.title}
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5" title={song.fileName}>
                            {song.fileName}
                          </p>
                          <div className="flex items-center gap-2 mt-1.5 text-[10px] font-semibold text-slate-400">
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatDuration(song.duration)}
                            </span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <HardDrive className="w-3 h-3" />
                              {formatFileSize(song.fileSize)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {isPlayingThis && (
                        <div className="space-y-1.5 pt-1 animate-in fade-in duration-200">
                          <div className="flex items-center justify-between text-[10px] font-mono text-emerald-700 dark:text-emerald-400 font-bold">
                            <span>{formatDuration(previewCurrentTime)}</span>
                            <span>{formatDuration(previewDuration || song.duration)}</span>
                          </div>
                          <Progress value={previewProgress} className="h-1.5 bg-emerald-100 dark:bg-emerald-950" />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-800/20 space-y-2.5">
                    <Button
                      type="button"
                      onClick={() => handleTogglePlayPreview(song)}
                      disabled={isLoadingThis}
                      className={cn(
                        'w-full rounded-xl font-bold text-xs gap-1.5 h-9 transition-all active:scale-95 shadow-xs',
                        isPlayingThis
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                      )}
                    >
                      {isLoadingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isPlayingThis ? (
                        <Pause className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      )}
                      <span>{isPlayingThis ? 'Jeda Preview' : 'Putar Preview'}</span>
                    </Button>

                    <div className="flex items-center gap-1.5">
                      {!isPrimaryActive ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleSetActiveSong(song)}
                          className="flex-1 rounded-xl text-[11px] font-bold h-8 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                          title="Jadikan backsound upload utama"
                        >
                          <Check className="w-3.5 h-3.5 mr-1" />
                          <span>Pilih Utama</span>
                        </Button>
                      ) : (
                        <div className="flex-1 text-center py-1">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                            Utama
                          </span>
                        </div>
                      )}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenEdit(song)}
                        className="rounded-xl h-8 px-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700"
                        title="Edit Judul & Berkas Lagu"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span className="text-[11px] font-bold ml-1">Edit</span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenDelete(song)}
                        className="rounded-xl h-8 px-2.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-rose-200 dark:border-rose-900/60"
                        title="Hapus Lagu Backsound"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="text-[11px] font-bold ml-1">Hapus</span>
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}

            {!isMaxSongs && (
              <button
                type="button"
                onClick={handleStartUpload}
                className="border-2 border-dashed border-slate-200 dark:border-slate-800 hover:border-emerald-500/60 dark:hover:border-emerald-500/40 rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-3 transition-all hover:bg-emerald-50/20 dark:hover:bg-emerald-950/10 min-h-[220px] group active:scale-95 cursor-pointer"
              >
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 group-hover:bg-emerald-100 dark:group-hover:bg-emerald-950/60 text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 flex items-center justify-center transition-colors">
                  <Plus className="w-6 h-6 stroke-[2.5]" />
                </div>
                <div>
                  <span className="font-extrabold text-sm text-slate-800 dark:text-slate-200 block group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                    Tambah Lagu #{songsList.length + 1}
                  </span>
                  <span className="text-xs text-slate-400 mt-0.5 block">
                    Klik untuk upload file MP3 / WAV / OGG
                  </span>
                </div>
              </button>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Upload Song Dialog Modal */}
      <Dialog open={isUploadModalOpen} onOpenChange={setIsUploadModalOpen}>
        <DialogContent className="max-w-[460px] rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Upload className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>Upload Musik Backsound Baru</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Pilih berkas audio (MP3, WAV, atau OGG, maks. 10 MB). Berkas akan disimpan ke dalam database aplikasi SIMPU.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="audio-file" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Pilih Berkas Audio <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="audio-file"
                ref={fileInputRef}
                type="file"
                accept="audio/mp3,audio/wav,audio/ogg,audio/mpeg,audio/aac,audio/m4a,.mp3,.wav,.ogg,.m4a"
                onChange={handleFileChange}
                disabled={isUploading}
                className="rounded-xl text-xs cursor-pointer file:cursor-pointer file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 file:font-bold dark:file:bg-emerald-950 dark:file:text-emerald-300"
              />
              {selectedFile && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 mt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {selectedFile.name} ({formatFileSize(selectedFile.size)})
                  </span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="song-title" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Judul Lagu <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="song-title"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Contoh: Nada Inspiratif UMKM"
                disabled={isUploading}
                className="rounded-xl text-xs"
              />
            </div>

            {isUploading && (
              <div className="space-y-2 p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-2xl border border-emerald-200 dark:border-emerald-800">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <span>{uploadStatusText}</span>
                  <span>{uploadProgress}%</span>
                </div>
                <Progress value={uploadProgress} className="h-2 bg-emerald-200 dark:bg-emerald-900" />
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsUploadModalOpen(false)}
              disabled={isUploading}
              className="rounded-xl text-xs font-bold"
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSaveUpload}
              disabled={isUploading || !selectedFile || !uploadTitle.trim()}
              className="rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            >
              {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>Simpan & Upload</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Song Dialog Modal */}
      <Dialog open={isEditModalOpen} onOpenChange={setIsEditModalOpen}>
        <DialogContent className="max-w-[460px] rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>Edit Lagu Backsound</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Ubah judul lagu, ganti file audio, atau jadikan lagu ini sebagai backsound utama.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-song-title" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Judul Lagu <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="edit-song-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Masukkan judul lagu..."
                disabled={isSavingEdit}
                className="rounded-xl text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-audio-file" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Ganti Berkas Audio (Opsional)
              </Label>
              <Input
                id="edit-audio-file"
                ref={editFileInputRef}
                type="file"
                accept="audio/mp3,audio/wav,audio/ogg,audio/mpeg,audio/aac,audio/m4a,.mp3,.wav,.ogg,.m4a"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setEditFile(f);
                }}
                disabled={isSavingEdit}
                className="rounded-xl text-xs cursor-pointer file:cursor-pointer file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 file:font-bold dark:file:bg-emerald-950 dark:file:text-emerald-300"
              />
              <p className="text-[11px] text-slate-400">
                {editFile
                  ? `Berkas baru dipilih: ${editFile.name} (${formatFileSize(editFile.size)})`
                  : `Berkas saat ini: ${editingSong?.fileName || '-'} (${formatFileSize(editingSong?.fileSize)})`}
              </p>
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Jadikan Backsound Utama
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Lagu ini akan diputar otomatis saat mode Musik Upload aktif.
                </span>
              </div>
              <Switch
                checked={isEditActive}
                onCheckedChange={setIsEditActive}
                className="data-[state=checked]:bg-emerald-600"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsEditModalOpen(false)}
              disabled={isSavingEdit}
              className="rounded-xl text-xs font-bold"
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSaveEdit}
              disabled={isSavingEdit || !editTitle.trim()}
              className="rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            >
              {isSavingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>Simpan Perubahan</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit YouTube Playlist Modal */}
      <Dialog open={isEditYtOpen} onOpenChange={setIsEditYtOpen}>
        <DialogContent className="max-w-[460px] rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Youtube className="w-5 h-5 text-rose-600 dark:text-rose-400" />
              <span>Edit Playlist YouTube</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Ubah nama playlist, ganti link playlist YouTube, atau jadikan sebagai playlist utama.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-yt-title" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Nama Playlist <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="edit-yt-title"
                value={editYtTitle}
                onChange={(e) => setEditYtTitle(e.target.value)}
                disabled={isSavingEditYt}
                className="rounded-xl text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-yt-url" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Link Playlist YouTube
              </Label>
              <Input
                id="edit-yt-url"
                value={editYtUrl}
                onChange={(e) => setEditYtUrl(e.target.value)}
                disabled={isSavingEditYt}
                className="rounded-xl text-xs"
              />
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Jadikan Playlist Utama
                </span>
                <span className="text-[11px] text-slate-500 block">
                  Playlist ini akan diputar saat mode Playlist YouTube aktif.
                </span>
              </div>
              <Switch
                checked={editYtActive}
                onCheckedChange={setEditYtActive}
                className="data-[state=checked]:bg-rose-600"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsEditYtOpen(false)}
              disabled={isSavingEditYt}
              className="rounded-xl text-xs font-bold"
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSaveEditYt}
              disabled={isSavingEditYt || !editYtTitle.trim()}
              className="rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white gap-1.5"
            >
              {isSavingEditYt ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>Simpan Perubahan</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Song Confirm Dialog */}
      <ConfirmDialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        icon={<Trash2 className="w-8 h-8 text-rose-500" />}
        title="Hapus Lagu Backsound?"
        description={`Apakah Anda yakin ingin menghapus lagu "${deletingSong?.title}"? Berkas audio dan data terkait akan dihapus secara permanen dari database.`}
        cancelText="Batal"
        confirmText="Hapus Lagu"
        variant="destructive"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
      />

      {/* Delete YouTube Playlist Confirm Dialog */}
      <ConfirmDialog
        open={isDeleteYtOpen}
        onOpenChange={setIsDeleteYtOpen}
        icon={<Trash2 className="w-8 h-8 text-rose-500" />}
        title="Hapus Playlist YouTube?"
        description={`Apakah Anda yakin ingin menghapus playlist "${deletingYt?.title}" dari daftar Music Backsound?`}
        cancelText="Batal"
        confirmText="Hapus Playlist"
        variant="destructive"
        isLoading={isDeletingYt}
        onConfirm={handleConfirmDeleteYt}
      />
    </div>
  );
}
