import { Fragment, type ReactNode, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  Library,
  Newspaper,
  Plus,
  Quote as QuoteIcon,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  getApi,
  showToast,
  useAiStatusStore,
  useJobsStore,
  useNewsStore,
  useQuotesStore,
  useSettingsStore,
  type ClockStyle,
  type ClockTimeFormat,
} from '@life-manager/core';
import { TOGGLEABLE_SECTIONS, type AiProviderId, type JobSearch } from '@life-manager/shared';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { ThemePicker } from '../theme/ThemePicker';
import { useRemembered } from '../lib/useRemembered';
import { SECTIONS } from '../sections';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Switch } from '../components/ui/Switch';
import { Field, Input, Select, Textarea } from '../components/ui/FormControls';
import { DriveSyncCard } from '../components/settings/DriveSyncCard';
import { SampleDataCard } from '../components/settings/SampleDataCard';
import { RemindersCard } from '../components/settings/RemindersCard';
import { BackupCard } from '../components/settings/BackupCard';
import { TrashCard } from '../components/settings/TrashCard';
import { NewsCategoriesDialog } from '../components/news/NewsCategoriesDialog';
import { renderQuoteMarkdown } from '../lib/quoteMarkdown';
// The repo root's version — bumped in lockstep with both apps on every release (see CLAUDE.md's
// "Cutting a release"), so the footer can never go stale the way a hardcoded string did.
import rootPackage from '../../../../package.json';
import clsx from 'clsx';

const SETTINGS_TABS = [
  { id: 'general', label: 'General' },
  { id: 'data', label: 'Sync & Backup' },
  { id: 'ai', label: 'AI' },
  { id: 'news', label: 'News & Jobs' },
  { id: 'library', label: 'Library' },
] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number]['id'];

export function SettingsScreen() {
  const [tab, setTab] = useRemembered<SettingsTab>('settings', 'general', SETTINGS_TABS.map((t) => t.id));
  const [query, setQuery] = useState('');
  const {
    readerPath,
    readerType,
    currency,
    clockStyle,
    clockTimeFormat,
    loaded,
    load,
    setReader,
    autoDetectReader,
    clearReader,
    setCurrency,
    setClockStyle,
    setClockTimeFormat,
  } = useSettingsStore();
  const [detecting, setDetecting] = useState(false);
  const [currencyDraft, setCurrencyDraft] = useState(currency);

  useEffect(() => setCurrencyDraft(currency), [currency]);

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  const browseForReader = async () => {
    const picked = await getApi().dialog.pickExecutable();
    if (picked) await setReader(picked, 'custom');
  };

  const runAutoDetect = async () => {
    setDetecting(true);
    const found = await autoDetectReader();
    setDetecting(false);
    if (!found) {
      showToast("Couldn't find Adobe Acrobat/Reader or Foxit Reader. Use Browse to pick it yourself.", { tone: 'error' });
    }
  };

  const cards: { tab: SettingsTab; words: string; card: ReactNode }[] = [
    {
      tab: 'general',
      words: 'theme dark light black hacker accent colour color zoom clock 24-hour time format',
      card: (
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ThemePicker />
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <div>
              <p className="text-sm font-medium">Window zoom</p>
              <p className="text-xs text-muted">Everything too small or too large? Resize the whole app's text and layout.</p>
            </div>
            <div className="shrink-0 text-right text-xs text-muted">
              <p>
                <kbd className="rounded border border-border bg-background px-1">Ctrl</kbd> +{' '}
                <kbd className="rounded border border-border bg-background px-1">Shift</kbd> +{' '}
                <kbd className="rounded border border-border bg-background px-1">+</kbd> to zoom in
              </p>
              <p>
                <kbd className="rounded border border-border bg-background px-1">Ctrl</kbd> +{' '}
                <kbd className="rounded border border-border bg-background px-1">−</kbd> to zoom out
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <div>
              <p className="text-sm font-medium">Time Table clock</p>
              <p className="text-xs text-muted">Which clock face the Time Table's Clock view shows.</p>
            </div>
            <div className="w-48 shrink-0">
              <Select value={clockStyle} onChange={(e) => setClockStyle(e.target.value as ClockStyle)}>
                <option value="classic">Classic view</option>
                <option value="liveRotating">Live Rotating Clock view</option>
              </Select>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <div>
              <p className="text-sm font-medium">Clock time format</p>
              <p className="text-xs text-muted">12-hour AM/PM or 24-hour military time — Live Rotating Clock view only.</p>
            </div>
            <div className="w-48 shrink-0">
              <Select value={clockTimeFormat} onChange={(e) => setClockTimeFormat(e.target.value as ClockTimeFormat)}>
                <option value="12h">12-hour (AM/PM)</option>
                <option value="24h">24-hour (military)</option>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>
      ),
    },
    {
      tab: 'general',
      words: 'currency pkr usd money',
      card: (
      <Card>
        <CardHeader>
          <CardTitle>Currency</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">
            Used for every amount in the app: Savings, the Wishlist, the Dashboard and food prices.
          </p>
          <div className="w-20 shrink-0">
            <Field label="Code">
              <Input
                value={currencyDraft}
                onChange={(e) => setCurrencyDraft(e.target.value.toUpperCase())}
                onBlur={() => setCurrency(currencyDraft)}
                placeholder="PKR"
                maxLength={3}
                className="text-center uppercase"
              />
            </Field>
          </div>
        </CardContent>
      </Card>
      ),
    },
    {
      tab: 'general',
      words: 'reminders notifications windows tray start background birthdays bills tasks',
      card: <RemindersCard platform="desktop" />,
    },
    {
      tab: 'general',
      words: 'sections hide show modules',
      card: (
        <SectionsCard />
      ),
    },
    {
      tab: 'general',
      words: 'life quotes',
      card: (
        <QuotesCard />
      ),
    },
    {
      tab: 'general',
      words: 'bug report help feedback',
      card: (
      <Card>
        <CardHeader>
          <CardTitle>Help &amp; feedback</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted">Found a bug, or something behaving oddly? Open an issue on GitHub.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => getApi().system.openExternal('https://github.com/PakCyberbot/PakCyberbot-Life-Manager/issues')}
          >
            <ExternalLink size={14} /> Report a bug
          </Button>
        </CardContent>
      </Card>
      ),
    },
    {
      tab: 'data',
      words: 'google drive sync auto connect',
      card: (
        <DriveSyncCard />
      ),
    },
    {
      tab: 'data',
      words: 'backups restore export import sample data',
      card: (
        <>
          <SampleDataCard />
          <BackupCard />
        </>
      ),
    },
    {
      tab: 'data',
      words: 'trash deleted restore undo',
      card: (
        <TrashCard />
      ),
    },
    {
      tab: 'ai',
      words: 'ai provider api key gemini openai anthropic claude codex opencode model',
      card: (
        <AiProvidersCard />
      ),
    },
    {
      tab: 'ai',
      words: 'entertainment verdict criteria prompt',
      card: (
        <EntertainmentPromptCard />
      ),
    },
    {
      tab: 'news',
      words: 'news categories rss feed blog',
      card: (
        <NewsCategoriesCard />
      ),
    },
    {
      tab: 'news',
      words: 'blog digest prompt',
      card: (
        <BlogDigestPromptCard />
      ),
    },
    {
      tab: 'news',
      words: 'job searches keywords',
      card: (
        <JobSearchesCard />
      ),
    },
    {
      tab: 'library',
      words: 'pdf reader adobe foxit external',
      card: (
      <Card>
        <CardHeader>
          <CardTitle>External PDF reader (optional)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="flex items-start gap-2 text-sm text-muted">
            <BookOpen size={16} className="mt-0.5 shrink-0" />
            Clicking a book in Library opens it in an in-app viewer by default, which tracks your bookmark
            automatically as you scroll and saves it when you close the window — no external reader needed for that.
            Configure one here only if you'd rather read in Adobe/Foxit's full app (via the small{' '}
            <ExternalLink size={12} className="inline" /> icon on a book card) — it'll jump to your saved page, but
            won't update the bookmark automatically since there's no way to see another app's state from outside it.
          </p>
          <div className="flex items-center justify-between rounded-lg bg-background px-3 py-2 text-sm">
            <span className="truncate text-muted">
              {readerPath ? (
                <>
                  <span className="font-medium text-foreground">{readerType}</span> — {readerPath}
                </>
              ) : (
                'No reader configured'
              )}
            </span>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={runAutoDetect} disabled={detecting}>
              <Wand2 size={14} /> {detecting ? 'Detecting…' : 'Auto-detect'}
            </Button>
            <Button variant="outline" size="sm" onClick={browseForReader}>
              <FolderOpen size={14} /> Browse
            </Button>
            {readerPath && (
              <Button variant="ghost" size="sm" onClick={clearReader}>
                Clear
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
      ),
    },
  ];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = cards.filter((c) => (words.length ? words.every((w) => c.words.includes(w)) : c.tab === tab));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <div className="relative w-64">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="!pl-8" />
        </div>
      </div>
      {words.length === 0 && (
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
          {SETTINGS_TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={clsx(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                tab === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted hover:text-foreground'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="text-sm text-muted">No setting matches “{query}”.</p>}
      {shown.map((c) => (
        <Fragment key={c.words}>{c.card}</Fragment>
      ))}

      <p className="text-center text-xs text-muted">PakCyberbot Life Manager · v{rootPackage.version} (desktop, local-first)</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

function QuotesCard() {
  const { quotes, fetchQuotes, addQuote, removeQuote, loaded } = useQuotesStore();
  const [text, setText] = useState('');
  const [author, setAuthor] = useState('');

  useEffect(() => {
    if (!loaded) fetchQuotes();
  }, [loaded, fetchQuotes]);

  const submit = async () => {
    if (!text.trim()) return;
    await addQuote(text.trim(), author.trim() || undefined);
    setText('');
    setAuthor('');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Life quotes</CardTitle>
        <Badge tone="library">{quotes.length}</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-muted">
          <QuoteIcon size={16} className="mt-0.5 shrink-0" />
          The Dashboard shows one of these at random each time you open it. Comes seeded with 5 to start — add your
          own or delete any of them.
        </p>

        <div className="space-y-1.5">
          {quotes.map((q) => (
            <div key={q.id} className="flex items-start gap-2 rounded-lg bg-background px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="italic leading-snug">"{renderQuoteMarkdown(q.text)}"</p>
                {q.author && <p className="mt-0.5 text-xs text-muted">— {q.author}</p>}
              </div>
              <button aria-label="Delete" title="Delete" onClick={() => removeQuote(q.id)} className="mt-0.5 shrink-0 text-muted hover:text-red-500">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <Field label="New quote">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="What do you want to be reminded of?" />
          </Field>
          <div className="flex gap-2">
            <Input
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Author (optional)"
              className="flex-1"
            />
            <Button size="sm" onClick={submit} disabled={!text.trim()}>
              <Plus size={14} /> Add
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// AI providers
// ---------------------------------------------------------------------------

const PROVIDERS: { id: AiProviderId; label: string; keyLabel?: string; keyPlaceholder?: string; consoleUrl?: string; cli?: boolean }[] = [
  { id: 'gemini', label: 'Google Gemini', keyLabel: 'Gemini API key', keyPlaceholder: 'AIza…', consoleUrl: 'https://aistudio.google.com/apikey' },
  { id: 'openai', label: 'OpenAI', keyLabel: 'OpenAI API key', keyPlaceholder: 'sk-…', consoleUrl: 'https://platform.openai.com/api-keys' },
  { id: 'anthropic', label: 'Anthropic (Claude)', keyLabel: 'Anthropic API key', keyPlaceholder: 'sk-ant-…', consoleUrl: 'https://console.anthropic.com/settings/keys' },
  { id: 'claude-cli', label: 'Claude Code CLI (local)', cli: true },
  { id: 'codex-cli', label: 'Codex CLI (local)', cli: true },
  { id: 'opencode-cli', label: 'opencode CLI (local)', cli: true },
];

const AI_USAGE_LOCATIONS = [
  'News & Updates — ranking and summarizing real articles',
  'Entertainment — "worth it" verdicts',
  'Earning Ways — idea suggestions and on-demand guides',
  'Jobs — ranking and commenting on real listings',
  'Food & Nutrition — benefits/calories/considerations',
  'Blogs digest on the Dashboard — summarizing your saved blogs',
];

function AiProvidersCard() {
  const [activeProvider, setActiveProvider] = useState<AiProviderId>('gemini');
  const [fallbackProvider, setFallbackProviderState] = useState<AiProviderId | 'none'>('none');
  const [keys, setKeys] = useState<Record<string, string>>({ gemini: '', openai: '', anthropic: '' });
  const [opencodeModel, setOpencodeModelState] = useState('');
  const [opencodeModels, setOpencodeModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { status: aiStatus, checking, load: loadAiStatus, checkNow, subscribe: subscribeAiStatus } = useAiStatusStore();

  useEffect(() => {
    Promise.all([
      getApi().settings.get('aiProvider'),
      getApi().settings.get('aiFallbackProvider'),
      getApi().settings.get('geminiApiKey'),
      getApi().settings.get('openaiApiKey'),
      getApi().settings.get('anthropicApiKey'),
      getApi().settings.get('aiOpencodeModel'),
    ]).then(([provider, fallback, gemini, openai, anthropic, opencodeModelSetting]) => {
      setActiveProvider((provider as AiProviderId) || 'gemini');
      setFallbackProviderState((fallback as AiProviderId) || 'none');
      setKeys({ gemini: gemini ?? '', openai: openai ?? '', anthropic: anthropic ?? '' });
      setOpencodeModelState(opencodeModelSetting ?? '');
      setLoaded(true);
    });
    loadAiStatus();
    subscribeAiStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // opencode is the only CLI provider with a real "list the models I can use" command to build a
  // picker from (see providers.ts's listOpenCodeModels) — fetched live, on demand, only once
  // opencode is actually picked as the active or fallback provider, rather than on every Settings
  // open, since it's a real CLI call (confirmed live: ~1-2s), not a cheap local lookup.
  const needsOpencodeModels = activeProvider === 'opencode-cli' || fallbackProvider === 'opencode-cli';
  const refreshOpencodeModels = async () => {
    setLoadingModels(true);
    const models = await getApi().ai.listOpenCodeModels();
    setOpencodeModels(models);
    setLoadingModels(false);
  };
  useEffect(() => {
    if (loaded && needsOpencodeModels && opencodeModels.length === 0 && !loadingModels) refreshOpencodeModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, needsOpencodeModels]);

  const selectProvider = async (id: AiProviderId) => {
    setActiveProvider(id);
    await getApi().settings.set('aiProvider', id);
  };

  const selectFallback = async (id: AiProviderId | 'none') => {
    setFallbackProviderState(id);
    await getApi().settings.set('aiFallbackProvider', id === 'none' ? '' : id);
  };

  const saveKey = async (id: AiProviderId, value: string) => {
    setKeys((k) => ({ ...k, [id]: value }));
    await getApi().settings.set(`${id}ApiKey`, value.trim());
  };

  const selectOpencodeModel = async (model: string) => {
    setOpencodeModelState(model);
    await getApi().settings.set('aiOpencodeModel', model);
  };

  if (!loaded) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI provider</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-muted">
          <Sparkles size={16} className="mt-0.5 shrink-0" />
          The API providers each work via their own API key — the only officially supported way for
          a third-party app to use any of them (a ChatGPT Plus or Claude Pro/Max subscription can't
          be used here). The three local CLI options instead shell out to that CLI tool already
          installed and signed in on this machine — no key stored for those. Keys are encrypted at
          rest.
        </p>

        <div className="rounded-lg bg-background p-3 text-xs text-muted">
          <p className="mb-1.5 font-medium text-foreground">Where AI is used in this app</p>
          <ul className="list-inside list-disc space-y-0.5">
            {AI_USAGE_LOCATIONS.map((loc) => (
              <li key={loc}>{loc}</li>
            ))}
          </ul>
        </div>

        <div
          className={clsx(
            'flex items-center justify-between gap-3 rounded-lg px-3 py-2.5',
            aiStatus?.ok ? 'bg-emerald-500/10' : aiStatus && !aiStatus.ok ? 'bg-red-500/10' : 'bg-background'
          )}
        >
          <div className="flex min-w-0 items-start gap-2 text-xs">
            {aiStatus?.ok ? (
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-500" />
            ) : aiStatus && !aiStatus.ok ? (
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-red-500" />
            ) : (
              <Sparkles size={15} className="mt-0.5 shrink-0 text-muted" />
            )}
            <div className="min-w-0">
              {aiStatus ? (
                <>
                  <p className={aiStatus.ok ? 'font-medium text-emerald-500' : 'font-medium text-red-500'}>
                    {PROVIDERS.find((p) => p.id === aiStatus.provider)?.label ?? aiStatus.provider}
                    {aiStatus.ok ? ' is working' : aiStatus.rateLimited ? ' — usage limit reached' : ' — unavailable'}
                  </p>
                  {!aiStatus.ok && aiStatus.error && <p className="mt-0.5 text-muted">{aiStatus.error}</p>}
                  <p className="mt-0.5 text-muted">Checked {new Date(aiStatus.checkedAt).toLocaleTimeString()}</p>
                </>
              ) : (
                <p className="text-muted">Not checked yet — no provider exposes a real "remaining credits" number, so this checks whether it responds right now.</p>
              )}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={checkNow} disabled={checking} className="shrink-0">
            <RefreshCw size={12} className={checking ? 'animate-spin' : undefined} /> {checking ? 'Checking…' : 'Check now'}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Active provider">
            <Select value={activeProvider} onChange={(e) => selectProvider(e.target.value as AiProviderId)}>
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Fallback provider (optional)">
            <Select value={fallbackProvider} onChange={(e) => selectFallback(e.target.value as AiProviderId | 'none')}>
              <option value="none">None</option>
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="text-xs text-muted">
          If the active provider fails (bad key, usage limit reached), News & Updates and the
          Blogs digest automatically retry once with the fallback provider before giving up.
        </p>

        <div className="space-y-3">
          {PROVIDERS.filter((p) => !p.cli).map((p) => (
            <div key={p.id} className="space-y-1.5 rounded-lg bg-background p-3">
              <div className="flex items-center justify-between">
                <Field label={p.keyLabel!} className="flex-1">
                  <Input
                    type="password"
                    value={keys[p.id]}
                    onChange={(e) => saveKey(p.id, e.target.value)}
                    placeholder={p.keyPlaceholder}
                  />
                </Field>
              </div>
              <Button variant="ghost" size="sm" onClick={() => getApi().system.openExternal(p.consoleUrl!)}>
                <ExternalLink size={12} /> Get a {p.label} key
              </Button>
            </div>
          ))}
          {PROVIDERS.filter((p) => p.cli).map((p) => (
            <div key={p.id} className="rounded-lg bg-background p-3 text-xs text-muted">
              <span className="font-medium text-foreground">{p.label}</span> — uses the{' '}
              <code className="rounded bg-surface px-1 py-0.5">{p.id.replace('-cli', '')}</code> command already
              installed and signed in on this machine. No key needed here; sign in via that CLI's own{' '}
              <code className="rounded bg-surface px-1 py-0.5">login</code> command outside this app.
            </div>
          ))}
        </div>

        {needsOpencodeModels && (
          <div className="space-y-2 rounded-lg bg-background p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-foreground">opencode model</p>
              <Button variant="ghost" size="sm" onClick={refreshOpencodeModels} disabled={loadingModels}>
                <RefreshCw size={12} className={loadingModels ? 'animate-spin' : undefined} /> {loadingModels ? 'Fetching…' : 'Refresh list'}
              </Button>
            </div>
            <p className="text-xs text-muted">
              Fetched live from <code className="rounded bg-surface px-1 py-0.5">opencode models</code> — the real
              list this machine's opencode account can actually use right now, not a hardcoded guess.
            </p>
            {loadingModels && opencodeModels.length === 0 ? (
              <p className="text-xs text-muted">Fetching the model list…</p>
            ) : opencodeModels.length === 0 ? (
              <p className="text-xs text-muted">
                Could not fetch a model list — make sure <code className="rounded bg-surface px-1 py-0.5">opencode</code> is
                installed and signed in, then Refresh.
              </p>
            ) : (
              <Select value={opencodeModel} onChange={(e) => selectOpencodeModel(e.target.value)}>
                <option value="">Default (let opencode choose)</option>
                {opencodeModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// News & Updates categories
// ---------------------------------------------------------------------------

function NewsCategoriesCard() {
  const { categories, fetchCategories, loaded } = useNewsStore();
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    if (!loaded) fetchCategories();
  }, [loaded, fetchCategories]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>News & Updates categories</CardTitle>
        <Badge tone="calendar">{categories.length}</Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-muted">
          <Newspaper size={16} className="mt-0.5 shrink-0" />
          Each category becomes a section on the News & Updates page — custom categories, Country/City, or a
          Blog/Website with a live preview. Managed in a popup so this list can grow without stretching Settings.
        </p>
        <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)}>
          <Newspaper size={14} /> Manage categories
        </Button>
      </CardContent>
      <NewsCategoriesDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Entertainment verdict criteria
// ---------------------------------------------------------------------------

function EntertainmentPromptCard() {
  const [prompt, setPrompt] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getApi()
      .settings.get('entertainmentPrompt')
      .then((value) => {
        setPrompt(value ?? '');
        setLoaded(true);
      });
  }, []);

  const save = () => getApi().settings.set('entertainmentPrompt', prompt.trim());

  if (!loaded) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Entertainment verdict criteria</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-muted">
          <Clapperboard size={16} className="mt-0.5 shrink-0" />
          Everyone weighs "worth it" differently — write your own take here and every Entertainment verdict will
          weigh it alongside <span className="font-medium">framework.md</span> §6 (if you've filled that in too;
          both are used together, this is just the quicker way to adjust it without editing a file).
        </p>
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onBlur={save}
          placeholder="e.g. I care most about whether something is genuinely relaxing vs. just numbing, and I don't mind pure fun as long as it's capped at a couple hours."
          rows={4}
        />
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Blog AI digest steering
// ---------------------------------------------------------------------------

function BlogDigestPromptCard() {
  const [prompt, setPrompt] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getApi()
      .settings.get('blogDigestPrompt')
      .then((value) => {
        setPrompt(value ?? '');
        setLoaded(true);
      });
  }, []);

  const save = () => getApi().settings.set('blogDigestPrompt', prompt.trim());

  if (!loaded) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Blog digest prompt</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-muted">
          <Newspaper size={16} className="mt-0.5 shrink-0" />
          Prepended to the prompt every blog/website category's AI digest uses (whichever AI provider is
          configured, API key or CLI) when it reads that page and picks out what's genuinely recent — write your
          own steer here, e.g. "only surface security/AI posts, skip product announcements" or "prefer deeply
          technical posts over company news." Leave blank to use the default instructions as-is.
        </p>
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onBlur={save}
          placeholder="e.g. I only care about cybersecurity and AI research posts — skip marketing, hiring, and company announcements."
          rows={3}
        />
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Job searches
// ---------------------------------------------------------------------------

function JobSearchesCard() {
  const { searches, fetchSearches, addSearch, updateSearch, removeSearch, loaded } = useJobsStore();
  const [label, setLabel] = useState('');
  const [keywords, setKeywords] = useState('');
  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    if (!loaded) fetchSearches();
  }, [loaded, fetchSearches]);

  const submit = async () => {
    if (!label.trim() || !keywords.trim()) return;
    await addSearch(label.trim(), keywords.trim(), prompt.trim());
    setLabel('');
    setKeywords('');
    setPrompt('');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Job searches</CardTitle>
        <Badge tone="money">{searches.length}</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-muted">
          <Briefcase size={16} className="mt-0.5 shrink-0" />
          Each search becomes a section on the Jobs page. Listings come from real free job boards (RemoteOK,
          Arbeitnow, We Work Remotely, Jobicy) — never invented — filtered by your keywords, then ranked by your AI
          provider against the prompt below.
        </p>

        <div className="space-y-3">
          {searches.map((s) => (
            <JobSearchRow key={s.id} search={s} onUpdate={updateSearch} onRemove={removeSearch} />
          ))}
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs font-medium text-muted">Add a search</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label, e.g. Security roles" />
            <Input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="Keywords, comma-separated" />
          </div>
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="What should the AI prioritize? e.g. remote-first, senior-level, no on-call requirements"
          />
          <Button size="sm" onClick={submit} disabled={!label.trim() || !keywords.trim()}>
            <Plus size={14} /> Add search
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function JobSearchRow({
  search,
  onUpdate,
  onRemove,
}: {
  search: JobSearch;
  onUpdate: (id: string, patch: Partial<JobSearch>) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const [label, setLabel] = useState(search.label);
  const [keywords, setKeywords] = useState(search.keywords);
  const [prompt, setPrompt] = useState(search.prompt ?? '');

  return (
    <div className="space-y-2 rounded-lg bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => onUpdate(search.id, { label })}
          className="flex-1 font-medium"
        />
        <button aria-label="Delete" title="Delete" onClick={() => onRemove(search.id)} className="shrink-0 text-muted hover:text-red-500">
          <Trash2 size={13} />
        </button>
      </div>
      <Input
        value={keywords}
        onChange={(e) => setKeywords(e.target.value)}
        onBlur={() => onUpdate(search.id, { keywords })}
        placeholder="Keywords, comma-separated"
      />
      <Textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onBlur={() => onUpdate(search.id, { prompt })}
        placeholder="What should the AI prioritize?"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sections — show/hide any module from the sidebar
// ---------------------------------------------------------------------------

function SectionsCard() {
  const { enabledSections, setSectionEnabled } = useSettingsStore();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sections</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-muted">
          <LayoutGrid size={16} className="mt-0.5 shrink-0" />
          Turn any section off to hide it from the sidebar entirely — nothing gets deleted, just hidden, and you can
          turn it back on any time. Dashboard and Settings always stay on so there's always a way back in here.
        </p>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {TOGGLEABLE_SECTIONS.map((id) => {
            const { label, icon: Icon } = SECTIONS[id];
            return (
              <div key={id} className="flex items-center justify-between gap-2 rounded-lg bg-background px-3 py-2">
                <span className="flex items-center gap-2 text-sm">
                  <Icon size={15} className="text-muted" />
                  {label}
                </span>
                <Switch
                  checked={enabledSections[id] !== false}
                  onChange={(checked) => setSectionEnabled(id, checked)}
                  label={`Toggle ${label}`}
                />
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
