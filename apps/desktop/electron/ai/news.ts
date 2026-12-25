// News & Updates: real articles from Google News RSS (free, keyless, no
// billing) + the configured AI provider to rank/prioritize and write a
// one-line "why it matters" for each — never asking the AI to produce a URL
// itself. Gemini's own "Google Search grounding" tool was tested live during
// development specifically to get real citation links this way, and turned
// out to require a billing-enabled Google Cloud project even on an otherwise
// free-tier key (429 "check your plan and billing", specific to that tool —
// plain generateContent calls work fine). This RSS-first design keeps the
// whole feature at $0 and guarantees every link is real, since it never
// passes through the AI at all.

import { callAIWithFallback, parseLenientJson, type AiProviderId } from './providers';

/** A site that never answers must not keep Refresh spinning. */
const FETCH_TIMEOUT_MS = 20_000;

export interface RawNewsItem {
  title: string;
  url: string;
  source: string | null;
  publishedAt: string | null;
}

export interface NewsItemResult extends RawNewsItem {
  summary: string | null;
  /** Only ever set by the blog AI digest (summarizeBlogDigest) — a short AI-assigned topic label
   * used to group that section on the Dashboard. Every other source leaves this undefined. */
  category?: string | null;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Shared RSS/Atom item-block parser, used both for Google News's own feed and for any arbitrary
 * feed URL the user adds (see fetchCustomRssFeed below) — plain regex over the XML, same
 * hand-rolled-over-a-real-parser discipline as every other XML/HTML scraping in this app
 * (fetchWebPreview's og:tag scraping, the RSS parsing this was always doing). `<item>` covers
 * RSS 2.0 (Google News and the overwhelming majority of real-world feeds); `<entry>` covers Atom,
 * whose link is an attribute (`<link href="...">`) rather than element text. */
function parseFeedXml(xml: string, limit: number): RawNewsItem[] {
  const items: RawNewsItem[] = [];
  const rssBlocks = xml.match(/<item\b[\s\S]*?<\/item>/g);
  const atomBlocks = !rssBlocks ? xml.match(/<entry\b[\s\S]*?<\/entry>/g) : null;
  const blocks = rssBlocks ?? atomBlocks ?? [];
  const isAtom = !rssBlocks && !!atomBlocks;

  for (const block of blocks.slice(0, limit)) {
    const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1];
    let link: string | null = null;
    if (isAtom) {
      link = block.match(/<link[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/)?.[1] ?? null;
    } else {
      link = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? null;
    }
    const pubDate = block.match(/<(?:pubDate|published|updated)>([\s\S]*?)<\/(?:pubDate|published|updated)>/)?.[1] ?? null;
    const source = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? null;
    if (title && link) {
      items.push({
        title: decodeXmlEntities(title.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/, '$1')).trim(),
        url: decodeXmlEntities(link).trim(),
        source: source ? decodeXmlEntities(source).trim() : null,
        publishedAt: pubDate,
      });
    }
  }
  return items;
}

async function fetchGoogleNewsRss(query: string, limit = 12): Promise<RawNewsItem[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) return [];
  return parseFeedXml(await res.text(), limit);
}

/** Any user-supplied RSS/Atom feed URL — same shape as a Google News digest (real items, AI-ranked
 * by fetchNewsForCategoryFromItems below), just sourced directly from the feed instead of a search
 * query. A realistic desktop-browser User-Agent is set since some feeds reject Node's default one,
 * same reasoning as fetchWebPreview. */
export async function fetchCustomRssFeed(feedUrl: string, limit = 20): Promise<RawNewsItem[]> {
  const res = await fetch(feedUrl, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' },
  });
  if (!res.ok) return [];
  return parseFeedXml(await res.text(), limit);
}

async function rankWithAI(
  provider: AiProviderId,
  apiKey: string,
  items: RawNewsItem[],
  framing: string,
  fallback: { provider: AiProviderId; apiKey: string; model?: string } | null,
  model?: string
): Promise<Map<number, string>> {
  const listText = items.map((it, i) => `${i + 1}. ${it.title} (${it.source ?? 'unknown source'})`).join('\n');
  const prompt =
    `Here are recent news headlines:\n${listText}\n\n` +
    `For someone interested in: "${framing}"\n\n` +
    'Pick up to 8 of the most relevant/important ones. Respond with ONLY a JSON array like ' +
    '[{"index": 1, "summary": "one sentence on why this matters"}], using the index numbers from the list above. ' +
    'No markdown fences, no other text.';

  const rawText = await callAIWithFallback(provider, apiKey, fallback?.provider ?? null, fallback?.apiKey ?? '', prompt, model, fallback?.model);
  if (!rawText) return new Map();

  const match = rawText.match(/\[[\s\S]*\]/);
  if (!match) return new Map();

  const parsed = parseLenientJson<{ index: number; summary: string }[]>(match[0]);
  if (!parsed) return new Map();
  const map = new Map<number, string>();
  for (const p of parsed) {
    if (typeof p.index === 'number' && typeof p.summary === 'string') map.set(p.index, p.summary);
  }
  return map;
}

export type AiConfig = {
  provider: AiProviderId;
  apiKey: string;
  model?: string;
  fallback?: { provider: AiProviderId; apiKey: string; model?: string } | null;
} | null;

/** Shared by both the Google-News-query digest and the custom-RSS-feed digest below — once you
 * already have real items in hand, ranking/summarizing them with AI (or falling back to raw feed
 * order without one) is identical either way. */
async function rankAndFormat(raw: RawNewsItem[], framing: string, ai: AiConfig): Promise<{ items: NewsItemResult[]; error?: string }> {
  if (raw.length === 0) {
    return { items: [], error: 'No results found.' };
  }

  if (!ai) {
    // No AI provider configured — still useful without one, just unranked/unsummarized.
    return { items: raw.slice(0, 8).map((r) => ({ ...r, summary: null })) };
  }

  const ranked = await rankWithAI(ai.provider, ai.apiKey, raw, framing, ai.fallback ?? null, ai.model);
  if (ranked.size === 0) {
    // AI call failed, returned nothing usable, or the key is bad — fall back
    // to raw feed order rather than showing nothing.
    return { items: raw.slice(0, 8).map((r) => ({ ...r, summary: null })) };
  }

  const items: NewsItemResult[] = [];
  for (const [index, summary] of ranked) {
    const raw1 = raw[index - 1];
    if (raw1) items.push({ ...raw1, summary });
  }
  return { items };
}

export async function fetchNewsForCategory(query: string, framing: string, ai: AiConfig): Promise<{ items: NewsItemResult[]; error?: string }> {
  const raw = await fetchGoogleNewsRss(query);
  if (raw.length === 0) return { items: [], error: 'No results found — try a different name or location.' };
  return rankAndFormat(raw, framing, ai);
}

export async function fetchNewsForRssCategory(feedUrl: string, framing: string, ai: AiConfig): Promise<{ items: NewsItemResult[]; error?: string }> {
  const raw = await fetchCustomRssFeed(feedUrl);
  if (raw.length === 0) return { items: [], error: 'Could not read any items from this feed — check the URL is a real RSS/Atom feed.' };
  return rankAndFormat(raw, framing, ai);
}

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** Strips a page down to plain text for feeding to the AI — same "hand-rolled regex over a real
 * HTML parser" discipline as every other HTML scraping in this app (fetchWebPreview's og:tag
 * extraction, this file's own RSS/Atom parsing). `<script>`/`<style>` blocks are dropped whole
 * (their text isn't real page content and would just waste prompt space), then every remaining
 * tag is stripped, a handful of common entities decoded, and whitespace collapsed. */
function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The "blog AI digest" — fetches a blog/website's homepage, strips it to plain text, and asks
 * the AI to pull out whichever posts look genuinely recent (best-effort "last ~2 weeks": there's
 * no real structured-date extraction here, just whatever date cues are visible in the page's own
 * text — a blog whose homepage doesn't show dates at all will come back empty rather than guess).
 * Returns `{ items: [] }` rather than an error whenever there's nothing to show (no AI configured,
 * fetch failed, nothing recent-looking found) — same "degrade gracefully, never break the feature
 * over an optional AI step" discipline as every other AI call in this app; the blog's own live
 * preview (fetchWebPreview, in main.ts) keeps working regardless of whether this succeeds.
 *
 * Every item's `url` is the blog's own base URL, **never** an AI-guessed link to the specific
 * post — this app never asks an AI to produce a URL (see this file's own header), and a
 * freeform blog homepage gives no reliable way to resolve "which exact link on this page goes
 * with this item" without a real per-site scraper. The honest trade-off: "read more" always lands
 * somewhere real (the blog itself), just not deep-linked to the specific post.
 *
 * Each item also gets a short AI-assigned `category` ("AI & ML", "Security", "Engineering", ...) —
 * real blogs (github.blog, confirmed live) already organize their own post lists this way, so
 * asking the AI to name the category it sees is just surfacing structure that's already there,
 * not inventing one. The Dashboard's "Blog Updates" section groups every blog's items by this
 * field across *all* configured blogs at once (not just one per blog), which is the point of
 * asking for up to 10 items per blog here instead of the earlier cap of 4 — one blog refresh is
 * meant to genuinely cover "what's new across this blog," not just its single top post.
 *
 * `customPrompt`, when set (Settings' "Blog digest prompt" field), is prepended before the fixed
 * instructions below — same pattern as Entertainment's own prompt override — letting the user
 * steer what counts as worth surfacing (e.g. "only AI/security posts, skip product announcements")
 * without touching code. */
export async function summarizeBlogDigest(
  url: string,
  blogName: string,
  ai: AiConfig,
  customPrompt?: string | null
): Promise<{ items: NewsItemResult[] }> {
  if (!ai) return { items: [] };

  let html: string;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'text/html' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return { items: [] };
    html = await res.text();
  } catch {
    return { items: [] };
  }

  // Real bug found live: an 8000-char cap looked generous but silently cut off every real blog
  // tested (github.blog, confirmed by inspecting the raw extracted text directly) — a modern
  // site's mega-menu/nav chrome alone can eat 8000+ characters before the actual post list (with
  // real dates) ever starts, so the AI was reliably being handed nothing but navigation and
  // correctly reporting "nothing looks recent." 24000 chars comfortably covers that plus the real
  // content on every blog tested, while staying a small, cheap prompt for any provider.
  const text = htmlToPlainText(html).slice(0, 24000);
  if (!text) return { items: [] };

  const today = new Date().toISOString().slice(0, 10);
  const prompt =
    (customPrompt?.trim() ? `${customPrompt.trim()}\n\n` : '') +
    `Today's date is ${today}. Here is the raw text content of the homepage of a blog/website called "${blogName}" (${url}):\n\n${text}\n\n` +
    'Identify up to 10 genuinely recent posts or updates — ones that look like they were published roughly within the last 2 weeks, ' +
    'based on any dates visible in this text. Ignore navigation/evergreen/old content, and ignore anything whose date you cannot ' +
    'reasonably judge as recent. For each one, also give a short category label (2-3 words, e.g. "AI & ML", "Security", ' +
    '"Engineering", "Product", "Company News") — use a category already visible on the page next to that post if there is one, ' +
    'otherwise your own best short label for what it\'s about. If nothing on this page looks recent, return an empty array — do not guess.\n\n' +
    'Respond with ONLY a JSON array like [{"title": "the post title", "summary": "one sentence on what it covers and why it matters", ' +
    '"category": "short topic label"}]. No markdown fences, no other text.';

  const rawText = await callAIWithFallback(
    ai.provider,
    ai.apiKey,
    ai.fallback?.provider ?? null,
    ai.fallback?.apiKey ?? '',
    prompt,
    ai.model,
    ai.fallback?.model
  );
  if (!rawText) return { items: [] };

  const match = rawText.match(/\[[\s\S]*\]/);
  if (!match) return { items: [] };

  const parsed = parseLenientJson<{ title?: string; summary?: string; category?: string }[]>(match[0]);
  if (!parsed) return { items: [] };

  // `publishedAt` is set to right now, deliberately, not the post's real (unknown) date — these
  // items already passed the prompt's own "does this look recent" filter, and every list that
  // sorts by `publishedAt` (the Dashboard's Important News box) would otherwise sink every blog
  // item to the bottom behind a `null` date, defeating the point of surfacing them at all.
  const fetchedAt = new Date().toISOString();
  return {
    items: parsed
      .filter((p): p is { title: string; summary?: string; category?: string } => !!p.title)
      .map((p) => ({
        title: p.title,
        summary: p.summary ?? null,
        url,
        source: blogName,
        publishedAt: fetchedAt,
        category: p.category?.trim() || null,
      })),
  };
}
