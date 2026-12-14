export type MusicSourceType = 'upload' | 'youtube';

export interface BacksoundSong {
  id: string;
  title: string;
  artist?: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  duration?: number;
  totalChunks: number;
  createdAt: number;
  updatedAt: number;
  isActive: boolean;
}

export interface YoutubeTrack {
  videoId: string;
  title: string;
  author?: string;
  duration?: number;
  durationText?: string;
  thumbnail?: string;
}

export interface YoutubePlaylist {
  id: string;
  playlistId: string; // YouTube playlist ID (PL...) or video ID if single video
  isSingleVideo?: boolean;
  url: string;
  title: string;
  author?: string;
  thumbnail?: string;
  tracks: YoutubeTrack[];
  trackCount?: number;
  createdAt: number;
  updatedAt: number;
  isActive: boolean;
}

export interface BacksoundConfig {
  enabled: boolean;
  volume: number; // 0 - 100
  activeSongId?: string;
  sourceType?: MusicSourceType; // Default source set by admin ('upload' | 'youtube')
  activePlaylistId?: string; // Active YoutubePlaylist id
  loop?: boolean;
  autoplayOnLogin?: boolean;
  updatedAt?: number;
  updatedBy?: string;
}
