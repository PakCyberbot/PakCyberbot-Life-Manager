import { create } from 'zustand';
import { newId, nowIso, readingMinutes, type WebLink, type WebLinkReadLength } from '@life-manager/shared';
import { getApi } from '../api';
import { extractArticle } from '../article';
import { announceDeleted } from './useFeedbackStore';

interface WebLinksState {
  webLinks: WebLink[];
  loading: boolean;
  loaded: boolean;
  /** ids currently waiting on a fetched preview — lets the UI show a per-card "fetching" state. */
  pendingPreviewIds: Set<string>;

  fetchWebLinks: () => Promise<void>;
  /** Creates the row immediately, then fills in the preview image/favicon (and title, if not user-set) asynchronously once it lands. `readLength` defaults to 'short' — the same default the database column itself falls back to for pre-existing rows. */
  addWebLink: (url: string, title?: string, notes?: string | null, readLength?: WebLinkReadLength) => Promise<WebLink>;
  updateWebLink: (id: string, patch: Partial<WebLink>) => Promise<void>;
  /** Saves the page's text for reading offline. False if the page has no article or can't be reached. */
  saveArticle: (id: string) => Promise<boolean>;
  savingArticleIds: Set<string>;
  removeWebLink: (id: string) => Promise<void>;
}

export const useWebLinksStore = create<WebLinksState>((set, get) => ({
  webLinks: [],
  loading: false,
  loaded: false,
  pendingPreviewIds: new Set(),
  savingArticleIds: new Set(),

  async fetchWebLinks() {
    set({ loading: true });
    const webLinks = await getApi().db.list<WebLink>('webLinks');
    set({ webLinks, loading: false, loaded: true });
  },

  async addWebLink(url, title, notes, readLength) {
    const userTitle = title?.trim();
    const link: WebLink = {
      id: newId(),
      title: userTitle || url,
      url,
      previewImage: null,
      favicon: null,
      notes: notes ?? null,
      status: 'to-explore',
      readLength: readLength ?? 'short',
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    };
    await getApi().db.create('webLinks', link);
    set({ webLinks: [link, ...get().webLinks] });
    void get().saveArticle(link.id);

    const pending = new Set(get().pendingPreviewIds);
    pending.add(link.id);
    set({ pendingPreviewIds: pending });

    const preview = await getApi()
      .media.fetchWebPreview(url)
      .catch(() => null);

    const stillPending = new Set(get().pendingPreviewIds);
    stillPending.delete(link.id);
    set({ pendingPreviewIds: stillPending });

    if (preview) {
      const patch: Partial<WebLink> = {
        previewImage: preview.image,
        favicon: preview.favicon,
        // A manually typed title always wins; otherwise use the page's own title once it's fetched.
        ...(userTitle ? {} : preview.title ? { title: preview.title } : {}),
      };
      const updatedAt = nowIso();
      await getApi().db.update('webLinks', link.id, { ...patch, updatedAt });
      set({ webLinks: get().webLinks.map((l) => (l.id === link.id ? { ...l, ...patch, updatedAt } : l)) });
    }

    return link;
  },

  async updateWebLink(id, patch) {
    const updatedAt = nowIso();
    await getApi().db.update('webLinks', id, { ...patch, updatedAt });
    set({ webLinks: get().webLinks.map((l) => (l.id === id ? { ...l, ...patch, updatedAt } : l)) });
  },

  async saveArticle(id) {
    const link = get().webLinks.find((l) => l.id === id);
    if (!link) return false;
    set({ savingArticleIds: new Set(get().savingArticleIds).add(id) });
    try {
      const html = await getApi().media.fetchPageHtml(link.url);
      const article = html ? await extractArticle(html) : null;
      // The link may have been deleted, or pointed somewhere else, while the page was loading.
      if (!article || get().webLinks.find((l) => l.id === id)?.url !== link.url) return false;
      await get().updateWebLink(id, { article: JSON.stringify(article), minutes: readingMinutes(article) });
      return true;
    } catch {
      return false;
    } finally {
      const left = new Set(get().savingArticleIds);
      left.delete(id);
      set({ savingArticleIds: left });
    }
  },

  async removeWebLink(id) {
    const removed = get().webLinks.find((l) => l.id === id);
    await getApi().db.remove('webLinks', id);
    if (removed) announceDeleted('webLinks', id, removed.title);
    set({ webLinks: get().webLinks.filter((l) => l.id !== id) });
  },
}));
