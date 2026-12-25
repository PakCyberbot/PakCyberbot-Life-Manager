import { create } from 'zustand';
import { newId, nowIso, type Video, type VideoKind } from '@life-manager/shared';
import { getApi } from '../api';
import { announceDeleted } from './useFeedbackStore';

export interface NewVideoInput {
  url: string;
  kind: VideoKind;
  tags?: string | null;
  /** Optional manual title override; auto-fetched from the URL when omitted. */
  title?: string;
}

interface VideosState {
  videos: Video[];
  loading: boolean;
  loaded: boolean;
  fetchVideos: () => Promise<void>;
  addVideo: (input: NewVideoInput) => Promise<Video>;
  updateVideo: (id: string, patch: Partial<Video>) => Promise<void>;
  removeVideo: (id: string) => Promise<void>;
}

/** The video's page states its length; the thumbnail lookup doesn't. */
async function addLength(video: Video) {
  const html = await Promise.resolve().then(() => getApi().media.fetchPageHtml(video.url)).catch(() => null);
  const seconds = Number(html?.match(/"lengthSeconds":"(\d+)"/)?.[1]);
  if (seconds > 0) await useVideosStore.getState().updateVideo(video.id, { minutes: Math.max(1, Math.round(seconds / 60)) });
}

export const useVideosStore = create<VideosState>((set, get) => ({
  videos: [],
  loading: false,
  loaded: false,

  async fetchVideos() {
    set({ loading: true });
    const videos = await getApi().db.list<Video>('videos');
    set({ videos, loading: false, loaded: true });
  },

  async addVideo(input) {
    // Best-effort — if the lookup fails (offline, unsupported host, etc.)
    // the video still gets added with whatever title was typed and no thumbnail.
    const meta = await getApi().media.fetchYouTubeThumbnail(input.url).catch(() => null);
    const video: Video = {
      id: newId(),
      title: input.title?.trim() || meta?.title || input.url,
      url: input.url,
      kind: input.kind,
      thumbnail: meta?.thumbnail ?? null,
      status: 'to-watch',
      tags: input.tags ?? null,
      notes: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('videos', video);
    set({ videos: [video, ...get().videos] });
    if (video.kind === 'video') void addLength(video);
    return video;
  },

  async updateVideo(id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('videos', id, { ...patch, updatedAt });
    set({ videos: get().videos.map((v) => (v.id === id ? { ...v, ...patch, updatedAt } : v)) });
  },

  async removeVideo(id) {
    const removed = get().videos.find((v) => v.id === id);
    await getApi().db.remove('videos', id);
    if (removed) announceDeleted('videos', id, removed.title);
    set({ videos: get().videos.filter((v) => v.id !== id) });
  },
}));
