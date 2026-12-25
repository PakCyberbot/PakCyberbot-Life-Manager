import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { DEFAULT_MODELS, getApi, modelSettingKey, OLLAMA_URL, useAiStatusStore, type AiModel } from '@life-manager/core';
import { AI_PROVIDER_LABEL, isCliProviderId, type AiProviderId } from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Field, Input, Select } from '../ui/FormControls';

const ORDER: AiProviderId[] = ['gemini', 'openai', 'anthropic', 'ollama', 'claude-cli', 'codex-cli', 'opencode-cli'];
const KEYS: Partial<Record<AiProviderId, { placeholder: string; url: string }>> = {
  gemini: { placeholder: 'AIza…', url: 'https://aistudio.google.com/apikey' },
  openai: { placeholder: 'sk-…', url: 'https://platform.openai.com/api-keys' },
  anthropic: { placeholder: 'sk-ant-…', url: 'https://console.anthropic.com/settings/keys' },
};

const USED_FOR = [
  'Ask your life: questions about your own records',
  'Goals: breaking one into milestones and tasks',
  'Review: a second opinion on your week',
  'Library: summaries of chapters and saved articles',
  'News: picking and summarising real articles and blogs',
  'Entertainment, Earning Ways, Jobs and Food: verdicts, ideas and comments',
];

const code = 'rounded bg-surface px-1 py-0.5';

export function AiProvidersCard() {
  const [settings, setSettings] = useState<Record<string, string> | null>(null);
  const { status, checking, load: loadStatus, checkNow, subscribe } = useAiStatusStore();

  useEffect(() => {
    const names = ['aiProvider', 'aiFallbackProvider', 'ollamaUrl', ...ORDER.map((p) => `${p}ApiKey`).filter((_, i) => KEYS[ORDER[i]]), ...ORDER.map(modelSettingKey)];
    void Promise.all(names.map(async (n) => [n, (await getApi().settings.get(n)) ?? ''] as const)).then((rows) => setSettings(Object.fromEntries(rows)));
    loadStatus();
    subscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!settings) return null;
  const save = (name: string, value: string) => {
    setSettings((s) => ({ ...s, [name]: value }));
    return getApi().settings.set(name, value.trim());
  };
  const active = (settings.aiProvider || 'gemini') as AiProviderId;
  const fallback = settings.aiFallbackProvider as AiProviderId | '';
  const inUse = [active, fallback].filter((p, i, all): p is AiProviderId => !!p && all.indexOf(p) === i);

  const details = (id: AiProviderId) => {
    const key = KEYS[id];
    return (
      <div key={id} className="space-y-3 rounded-lg bg-background p-3">
        <p className="text-sm font-medium">{AI_PROVIDER_LABEL[id]}</p>
        {key && (
          <Field label="API key">
            <Input type="password" value={settings[`${id}ApiKey`]} onChange={(e) => void save(`${id}ApiKey`, e.target.value)} placeholder={key.placeholder} />
            <span className="mt-1 block text-xs text-muted">Stays on this device. It isn't synced or put in backups.</span>
          </Field>
        )}
        {key && !settings[`${id}ApiKey`] && (
          <Button variant="ghost" size="sm" onClick={() => void getApi().system.openExternal(key.url)}>
            <ExternalLink size={12} /> Get a key
          </Button>
        )}
        {id === 'ollama' && (
          <>
            <p className="text-xs text-muted">
              Free, private and works offline: the model runs on this computer. Install Ollama from ollama.com, then get a model, for example <code className={code}>ollama pull llama3.2</code>. Small models are slower and less
              accurate than the online ones.
            </p>
            <Field label="Address">
              <Input value={settings.ollamaUrl} onChange={(e) => void save('ollamaUrl', e.target.value)} placeholder={OLLAMA_URL} />
            </Field>
          </>
        )}
        {isCliProviderId(id) && (
          <p className="text-xs text-muted">
            Uses the <code className={code}>{id.replace('-cli', '')}</code> command installed and signed in on this computer. No key needed.
          </p>
        )}
        {(!key || settings[`${id}ApiKey`]) && (
          <ModelField id={id} value={settings[modelSettingKey(id)]} account={id === 'ollama' ? settings.ollamaUrl : (settings[`${id}ApiKey`] ?? '')} onChange={(model) => void save(modelSettingKey(id), model)} />
        )}
      </div>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI provider</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Use">
            <Select value={active} onChange={(e) => void save('aiProvider', e.target.value)}>
              {ORDER.map((p) => (
                <option key={p} value={p}>
                  {AI_PROVIDER_LABEL[p]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="If that fails, try">
            <Select value={fallback} onChange={(e) => void save('aiFallbackProvider', e.target.value)}>
              <option value="">Nothing else</option>
              {ORDER.filter((p) => p !== active).map((p) => (
                <option key={p} value={p}>
                  {AI_PROVIDER_LABEL[p]}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className={clsx('flex items-center justify-between gap-3 rounded-lg px-3 py-2.5', status?.ok ? 'bg-emerald-500/10' : status ? 'bg-red-500/10' : 'bg-background')}>
          <div className="flex min-w-0 items-start gap-2 text-xs">
            {status?.ok ? (
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-500" />
            ) : status ? (
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-red-500" />
            ) : (
              <Sparkles size={15} className="mt-0.5 shrink-0 text-muted" />
            )}
            <div className="min-w-0">
              {status ? (
                <>
                  <p className={clsx('font-medium', status.ok ? 'text-emerald-500' : 'text-red-500')}>
                    {AI_PROVIDER_LABEL[status.provider]}
                    {status.ok ? ' is working' : status.rateLimited ? ': usage limit reached' : ' is not available'}
                  </p>
                  {!status.ok && status.error && <p className="mt-0.5 text-muted">{status.error}</p>}
                  <p className="mt-0.5 text-muted">Checked {new Date(status.checkedAt).toLocaleTimeString()}</p>
                </>
              ) : (
                <p className="text-muted">Not checked yet. This asks it one tiny question.</p>
              )}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={checkNow} disabled={checking} className="shrink-0">
            <RefreshCw size={12} className={checking ? 'animate-spin' : undefined} /> {checking ? 'Checking…' : 'Check now'}
          </Button>
        </div>

        {inUse.map(details)}
        {ORDER.some((p) => KEYS[p] && !inUse.includes(p) && settings[`${p}ApiKey`]) && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted hover:text-foreground">Keys saved for other providers</summary>
            <div className="mt-3 space-y-3">{ORDER.filter((p) => KEYS[p] && !inUse.includes(p) && settings[`${p}ApiKey`]).map(details)}</div>
          </details>
        )}

        <div className="text-xs text-muted">
          <p className="mb-1.5 font-medium text-foreground">What it's used for</p>
          <ul className="list-inside list-disc space-y-0.5">
            {USED_FOR.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
          <p className="mt-3">
            Google, OpenAI and Anthropic need an API key. A ChatGPT Plus or Claude Pro subscription can't be used by other apps, except through their own command-line tools above. The phone uses whichever online provider has a key.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

/** The model, from the provider's own list. A chosen one that's gone from the list stays visible. */
function ModelField({ id, value, account, onChange }: { id: AiProviderId; value: string; /** Changing it means a different list. */ account: string; onChange: (model: string) => void }) {
  const [models, setModels] = useState<AiModel[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const typed = id === 'codex-cli';

  const refresh = useCallback(async () => {
    setLoading(true);
    const found = await getApi().ai.listModels(id);
    setModels(found.models);
    setError(found.error ?? null);
    setLoading(false);
  }, [id]);
  useEffect(() => {
    if (typed) return;
    const timer = setTimeout(() => void refresh(), 600);
    return () => clearTimeout(timer);
  }, [account, refresh, typed]);

  if (typed) {
    return (
      <Field label="Model (optional)">
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Codex's own default" />
      </Field>
    );
  }
  const usual = id === 'gemini' || id === 'openai' || id === 'anthropic' ? `Usual (${DEFAULT_MODELS[id]})` : id === 'ollama' ? 'First one installed' : "The command's own default";
  return (
    <div>
      <div className="flex items-end gap-2">
        <Field label="Model" className="min-w-0 flex-1">
          <Select value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">{usual}</option>
            {value && !models.some((m) => m.id === value) && <option value={value}>{value}</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        <Button variant="ghost" size="icon" onClick={() => void refresh()} disabled={loading} title="Refresh the list" aria-label="Refresh the list">
          <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
        </Button>
      </div>
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
      {!error && value && models.length > 0 && !models.some((m) => m.id === value) && <p className="mt-1 text-xs text-amber-500">This model is no longer offered. Pick another.</p>}
    </div>
  );
}

/** For the phone, which can only use the online services. Which one goes first is the desktop's choice. */
export function AiKeysCard() {
  const [keys, setKeys] = useState<Partial<Record<AiProviderId, string>> | null>(null);
  const online = ORDER.filter((id) => KEYS[id]);
  useEffect(() => {
    void Promise.all(online.map(async (id) => [id, (await getApi().settings.get(`${id}ApiKey`)) ?? ''] as const)).then((rows) => setKeys(Object.fromEntries(rows)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!keys) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI keys</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted">One is enough. Keys stay on this phone: they aren't synced or put in backups, so enter them here even if your computer has them.</p>
        {online.map((id) => (
          <div key={id}>
            <Field label={AI_PROVIDER_LABEL[id]}>
              <Input
                type="password"
                autoComplete="off"
                value={keys[id]}
                placeholder={KEYS[id]!.placeholder}
                onChange={(e) => setKeys({ ...keys, [id]: e.target.value })}
                onBlur={(e) => void getApi().settings.set(`${id}ApiKey`, e.target.value.trim())}
              />
            </Field>
            {!keys[id] && (
              <Button variant="ghost" size="sm" onClick={() => void getApi().system.openExternal(KEYS[id]!.url)}>
                <ExternalLink size={12} /> Get a key
              </Button>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
