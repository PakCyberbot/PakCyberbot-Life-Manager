// The AI services reached over HTTP, for both apps. Plain fetch, no SDKs.
//
// Model names go stale. Each service publishes shutdown dates; when one starts failing, look here
// first. (gpt-4o-mini ends 14 January 2027; claude-sonnet-4-5 ended 30 November 2026.)

export type ApiProviderId = 'gemini' | 'openai' | 'anthropic' | 'ollama';
export const API_PROVIDER_IDS: ApiProviderId[] = ['gemini', 'openai', 'anthropic', 'ollama'];

export const DEFAULT_MODELS: Record<ApiProviderId, string> = {
  gemini: 'gemini-3.6-flash',
  openai: 'gpt-6-luna',
  anthropic: 'claude-sonnet-5-6',
  /** Whichever is installed. */
  ollama: '',
};
export const OLLAMA_URL = 'http://127.0.0.1:11434';

/** The setting holding the model picked for a provider. */
export const modelSettingKey = (provider: string) => (provider === 'opencode-cli' ? 'aiOpencodeModel' : `${provider}Model`);

export interface AiFailure {
  status: number;
  message: string;
  /** The usage limit is reached, rather than a bad key or no connection. */
  rateLimited: boolean;
}
export type AiReply = { text: string; failure?: undefined } | { text: null; failure: AiFailure };
export interface AiModel {
  id: string;
  label: string;
}

const API_TIMEOUT_MS = 150_000;
/** A model on this computer may first have to be loaded from disk. */
const LOCAL_TIMEOUT_MS = 280_000;

const fail = (status: number, message: string, rateLimited = false): AiReply => ({ text: null, failure: { status, message, rateLimited } });

export function looksRateLimited(status: number, body: string): boolean {
  return status === 429 || /quota|resource_exhausted|rate[ _]limit/i.test(body);
}

/** Services answer errors as JSON; this is the sentence meant for people. */
function errorSentence(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { error?: string | { message?: string } };
    return (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) || null;
  } catch {
    return null;
  }
}

async function request(url: string, init: RequestInit, timeoutMs: number): Promise<{ data: unknown } | { failure: AiFailure }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const body = await res.text();
    if (!res.ok) return { failure: { status: res.status, message: (errorSentence(body) ?? body.slice(0, 300)) || `HTTP ${res.status}`, rateLimited: looksRateLimited(res.status, body) } };
    return { data: JSON.parse(body) };
  } catch (err) {
    const message = controller.signal.aborted ? 'The AI took too long to answer.' : err instanceof Error ? err.message : 'No connection.';
    return { failure: { status: 0, message, rateLimited: false } };
  } finally {
    clearTimeout(timer);
  }
}

/** Where a provider lives and how to get in. For Ollama, `key` is its address. */
function endpoint(provider: ApiProviderId, key: string): { base: string; headers: Record<string, string> } {
  switch (provider) {
    case 'gemini':
      return { base: 'https://generativelanguage.googleapis.com/v1beta', headers: { 'x-goog-api-key': key } };
    case 'openai':
      return { base: 'https://api.openai.com/v1', headers: { Authorization: `Bearer ${key}` } };
    case 'anthropic':
      return { base: 'https://api.anthropic.com/v1', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } };
    case 'ollama':
      return { base: (key || OLLAMA_URL).replace(/\/+$/, ''), headers: {} };
  }
}

const OLLAMA_OFF = 'Ollama is not answering. Make sure it is running on this computer.';

export async function callApiProvider(provider: ApiProviderId, key: string, prompt: string, model?: string): Promise<AiReply> {
  const { base, headers } = endpoint(provider, key);
  let name = model || DEFAULT_MODELS[provider];
  if (provider === 'ollama' && !name) {
    const { models, error } = await listApiModels('ollama', key);
    if (!models.length) return fail(0, error ?? 'Ollama has no model yet. Get one first, for example: ollama pull llama3.2');
    name = models[0].id;
  }
  const messages = [{ role: 'user', content: prompt }];
  const [path, body]: [string, unknown] = {
    gemini: [`/models/${name}:generateContent`, { contents: [{ parts: [{ text: prompt }] }] }],
    openai: ['/chat/completions', { model: name, messages }],
    // Thinking counts towards max_tokens, so a tight limit would cut the answer off, or leave none.
    anthropic: ['/messages', { model: name, max_tokens: 16000, messages }],
    // Ollama silently drops whatever doesn't fit its small default window, so ask for enough.
    ollama: ['/api/chat', { model: name, messages, stream: false, options: { num_ctx: Math.min(32768, Math.max(4096, Math.ceil(prompt.length / 3) + 2048)) } }],
  }[provider] as [string, unknown];

  const result = await request(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }, provider === 'ollama' ? LOCAL_TIMEOUT_MS : API_TIMEOUT_MS);
  if ('failure' in result) {
    if (provider === 'ollama' && result.failure.status === 0 && !result.failure.message.includes('too long')) return fail(0, OLLAMA_OFF);
    return { text: null, failure: result.failure };
  }
  const { text, refused } = readAnswer(provider, result.data);
  if (refused) return fail(0, 'The AI declined to answer this.');
  return text.trim() ? { text } : fail(0, 'The AI sent back an empty answer.');
}

function readAnswer(provider: ApiProviderId, data: unknown): { text: string; refused: boolean } {
  if (provider === 'gemini') {
    const d = data as { promptFeedback?: { blockReason?: string }; candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    const text = d.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('') ?? '';
    return { text, refused: !text && (!!d.promptFeedback?.blockReason || d.candidates?.[0]?.finishReason === 'SAFETY') };
  }
  if (provider === 'openai') {
    const message = (data as { choices?: { message?: { content?: string | null; refusal?: string | null } }[] }).choices?.[0]?.message;
    return { text: message?.content ?? '', refused: !!message?.refusal };
  }
  if (provider === 'anthropic') {
    const d = data as { stop_reason?: string; content?: { type?: string; text?: string }[] };
    return { text: d.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '', refused: d.stop_reason === 'refusal' };
  }
  const text = (data as { message?: { content?: string } }).message?.content ?? '';
  return { text: text.replace(/<think>[\s\S]*?<\/think>/g, ''), refused: false };
}

/** The models this key can use right now, newest first where the service says so. */
export async function listApiModels(provider: ApiProviderId, key: string): Promise<{ models: AiModel[]; error?: string }> {
  const { base, headers } = endpoint(provider, key);
  const path = { gemini: '/models?pageSize=1000', openai: '/models', anthropic: '/models?limit=1000', ollama: '/api/tags' }[provider];
  const result = await request(base + path, { headers }, 20_000);
  if ('failure' in result) return { models: [], error: provider === 'ollama' && result.failure.status === 0 ? OLLAMA_OFF : result.failure.message };
  if (provider === 'gemini') {
    const all = (result.data as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] }).models ?? [];
    return {
      models: all
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent') && !/tts|image|audio|live|robotics|computer-use|embedding/.test(m.name))
        .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName ?? m.name })),
    };
  }
  if (provider === 'openai') {
    const all = (result.data as { data?: { id: string; created?: number }[] }).data ?? [];
    return {
      models: all
        .filter((m) => /^(gpt|o\d|chatgpt)/.test(m.id) && !/audio|realtime|tts|transcribe|image|instruct|search|codex|live|moderation/.test(m.id))
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((m) => ({ id: m.id, label: m.id })),
    };
  }
  if (provider === 'anthropic') {
    const all = (result.data as { data?: { id: string; display_name?: string }[] }).data ?? [];
    return { models: all.map((m) => ({ id: m.id, label: m.display_name ?? m.id })) };
  }
  const all = (result.data as { models?: { name: string; details?: { parameter_size?: string } }[] }).models ?? [];
  return { models: all.filter((m) => !/embed/.test(m.name)).map((m) => ({ id: m.name, label: m.details?.parameter_size ? `${m.name} (${m.details.parameter_size})` : m.name })) };
}
