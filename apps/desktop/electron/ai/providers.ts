// Multi-provider AI text calls — every provider is used via its own API key,
// the only officially supported integration path for a third-party app like
// this one. There is no legitimate way to authenticate against a ChatGPT
// Plus or Claude Pro/Max *subscription* from outside OpenAI's/Anthropic's own
// apps (OpenAI bills API usage separately from ChatGPT Plus by design;
// Claude's subscription access is scoped to Anthropic's own products,
// including Claude Code, which is what built this file). Reverse-engineering
// either web app's session to fake that would violate their Terms of
// Service and risk the user's account — not something this app will do.
//
// Model names below are current as of this writing but WILL go stale —
// Gemini's own API told us mid-development that gemini-2.5-flash had been
// retired in favor of gemini-3.6-flash. If a provider starts failing, that's
// the first thing to check; update the constant, nothing else should need to
// change.

// CLI providers are a different kind of integration from the three above: not an API key, but
// shelling out to a CLI tool the user already has installed and signed in on this machine
// (claude/codex/opencode), in each one's own non-interactive "prompt mode." This is a genuinely
// different thing from the subscription-scraping this file's own header warns against — it's
// delegating to a real local process under the user's own existing authentication, the same way
// this app already shells out to nothing else but could; no session cookies or tokens are ever
// touched by this app directly. Exists specifically as a *fallback* for when the configured API
// key fails (bad key, exhausted quota) — see callAIWithFallback below — so a news refresh or a
// verdict doesn't just silently do nothing the moment one provider's quota runs out.
export type CliProviderId = 'claude-cli' | 'codex-cli' | 'opencode-cli';
export type AiProviderId = 'gemini' | 'openai' | 'anthropic' | CliProviderId;

export const CLI_PROVIDER_IDS: CliProviderId[] = ['claude-cli', 'codex-cli', 'opencode-cli'];
export function isCliProvider(provider: AiProviderId): provider is CliProviderId {
  return CLI_PROVIDER_IDS.includes(provider as CliProviderId);
}

const GEMINI_MODEL = 'gemini-3.6-flash';
const OPENAI_MODEL = 'gpt-4o-mini';
const ANTHROPIC_MODEL = 'claude-sonnet-4-5';
const CLI_TIMEOUT_MS = 120_000;

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

interface OpenAiResponse {
  choices?: { message?: { content?: string } }[];
}

interface AnthropicResponse {
  content?: { text?: string }[];
}

// --- Last-call error tracking -------------------------------------------------
// callAI's public contract (string | null) is relied on by every AI feature
// across the codebase and deliberately stays that way — changing it would
// ripple through News/Entertainment/Earning Ways/Jobs/Food. Instead, each
// provider function records the *reason* for a failure here on every call
// (cleared on success), so a caller who wants to know *why* the last call
// failed — specifically main.ts's AI status check — can ask separately
// without every other caller needing to change. See ai/health.ts.

export interface AiCallError {
  provider: AiProviderId;
  status: number;
  message: string;
  /** True if this looks like a quota/rate-limit failure rather than a bad key, network issue, etc. */
  rateLimited: boolean;
  at: string;
}

let lastError: AiCallError | null = null;

export function getLastAiError(): AiCallError | null {
  return lastError;
}

function looksRateLimited(status: number, bodyText: string): boolean {
  if (status === 429) return true;
  const lower = bodyText.toLowerCase();
  return lower.includes('quota') || lower.includes('resource_exhausted') || lower.includes('rate limit') || lower.includes('rate_limit');
}

async function recordFailure(provider: AiProviderId, res: Response): Promise<void> {
  const bodyText = await res.text().catch(() => '');
  lastError = {
    provider,
    status: res.status,
    message: bodyText.slice(0, 300) || res.statusText || `HTTP ${res.status}`,
    rateLimited: looksRateLimited(res.status, bodyText),
    at: new Date().toISOString(),
  };
}

async function callGemini(apiKey: string, prompt: string): Promise<string | null> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    }
  );
  if (!res.ok) {
    await recordFailure('gemini', res);
    return null;
  }
  lastError = null;
  const data = (await res.json()) as GeminiResponse;
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? null;
}

async function callOpenAI(apiKey: string, prompt: string): Promise<string | null> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: OPENAI_MODEL, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!res.ok) {
    await recordFailure('openai', res);
    return null;
  }
  lastError = null;
  const data = (await res.json()) as OpenAiResponse;
  return data.choices?.[0]?.message?.content ?? null;
}

async function callAnthropic(apiKey: string, prompt: string): Promise<string | null> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({ model: ANTHROPIC_MODEL, max_tokens: 1024, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!res.ok) {
    await recordFailure('anthropic', res);
    return null;
  }
  lastError = null;
  const data = (await res.json()) as AnthropicResponse;
  return data.content?.map((c) => c.text ?? '').join('') ?? null;
}

function recordCliFailure(provider: AiProviderId, message: string): void {
  lastError = { provider, status: 0, message: message.slice(0, 300), rateLimited: false, at: new Date().toISOString() };
}

/** `claude -p` in restricted mode (no Bash/PowerShell/code-running tools, no WebFetch) — this app
 * only ever wants text generation out of it, never for the CLI to go exploring or running
 * commands on the user's machine. --output-format json gives one JSON object on stdout with the
 * final text in its `result` field — confirmed live against a real installed `claude` CLI during
 * development, not assumed from docs alone.
 *
 * Every CLI call here ends the child's own stdin immediately after spawning. Real gotcha found
 * live: Node's execFile leaves a child's stdin pipe open by default, and `codex exec` in
 * particular (confirmed; the other two weren't individually confirmed to hang, but ending an
 * unused stdin is free) treats a still-open, silent stdin as "more input may be coming" and waits
 * on it forever rather than proceeding with just the prompt argument — reproduced as a genuine
 * 120s hang before finding this fix, not a timeout tuning issue. */
async function callClaudeCli(prompt: string): Promise<string | null> {
  const { execFile } = await import('node:child_process');
  return new Promise((resolve) => {
    const child = execFile(
      'claude',
      ['-p', '--restricted', '--output-format', 'json', prompt],
      { timeout: CLI_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          recordCliFailure('claude-cli', stderr || err.message);
          resolve(null);
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as { result?: string; is_error?: boolean };
          if (parsed.is_error || typeof parsed.result !== 'string') {
            recordCliFailure('claude-cli', 'claude CLI reported an error result');
            resolve(null);
            return;
          }
          lastError = null;
          resolve(parsed.result);
        } catch {
          recordCliFailure('claude-cli', 'Could not parse claude CLI output as JSON');
          resolve(null);
        }
      }
    );
    child.stdin?.end();
  });
}

/** `codex exec` in a read-only sandbox, pointed at a scratch directory so it never touches this
 * app's or the user's real project files, with its final message written to a temp file via
 * -o/--output-last-message — the documented, clean way to get just the answer text rather than
 * scraping it out of the interactive transcript. --skip-git-repo-check since the scratch dir is
 * never a git repo. Confirmed live against a real installed `codex` CLI. */
async function callCodexCli(prompt: string): Promise<string | null> {
  const { execFile } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-manager-codex-'));
  const outFile = path.join(scratchDir, 'output.txt');
  return new Promise((resolve) => {
    const child = execFile(
      'codex',
      ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '-C', scratchDir, '-o', outFile, prompt],
      { timeout: CLI_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
      (err, _stdout, stderr) => {
        try {
          if (err) {
            recordCliFailure('codex-cli', stderr || err.message);
            resolve(null);
            return;
          }
          if (!fs.existsSync(outFile)) {
            recordCliFailure('codex-cli', 'codex CLI produced no output file');
            resolve(null);
            return;
          }
          const text = fs.readFileSync(outFile, 'utf-8').trim();
          lastError = null;
          resolve(text || null);
        } finally {
          fs.rmSync(scratchDir, { recursive: true, force: true });
        }
      }
    );
    child.stdin?.end();
  });
}

/** `opencode run --format json` streams one JSON event per line (JSONL) rather than a single
 * result object — confirmed live that the CLI itself runs and emits this shape, but a real
 * successful run's own event shape could *not* be confirmed live during development (this
 * machine's opencode account had already hit its own free-tier usage limit, a 429-style
 * `provider.free-limit` error, independent of this app's own three API providers entirely).
 * Implemented from opencode's documented event stream instead: scans every line for any `text`
 * field on a message/part-type event and concatenates them, which degrades harmlessly (an empty
 * result, not a crash) if a future opencode version's event shape differs from this. Treat this
 * path as the least battle-tested of the three CLI providers until it's actually exercised with a
 * working opencode account. */
async function callOpenCodeCli(prompt: string): Promise<string | null> {
  const { execFile } = await import('node:child_process');
  return new Promise((resolve) => {
    const child = execFile(
      'opencode',
      ['run', '--format', 'json', prompt],
      { timeout: CLI_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          recordCliFailure('opencode-cli', stderr || err.message);
          resolve(null);
          return;
        }
        const texts: string[] = [];
        let sawError = false;
        for (const line of stdout.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const event = JSON.parse(trimmed) as { type?: string; error?: { message?: string }; part?: { type?: string; text?: string }; text?: string };
            if (event.type === 'error') {
              sawError = true;
              recordCliFailure('opencode-cli', event.error?.message ?? 'opencode CLI reported an error event');
              continue;
            }
            const text = event.part?.text ?? event.text;
            if (event.part?.type === 'text' && typeof text === 'string') texts.push(text);
          } catch {
            // Not every line is JSON we recognize — ignore and keep scanning, rather than
            // failing the whole call over one unparsed line.
          }
        }
        if (texts.length > 0) {
          lastError = null;
          resolve(texts.join(''));
          return;
        }
        if (!sawError) recordCliFailure('opencode-cli', 'No text content found in opencode CLI output');
        resolve(null);
      }
    );
    child.stdin?.end();
  });
}

/** Returns the model's raw text reply, or null on any failure (bad key, rate limit, network, a CLI
 * provider not installed/signed in, etc.) — callers should degrade gracefully, never throw the
 * user out of a flow over an optional AI feature. `apiKey` is ignored for CLI providers (they use
 * their own CLI's own local sign-in, never a key this app holds). */
export async function callAI(provider: AiProviderId, apiKey: string, prompt: string): Promise<string | null> {
  try {
    switch (provider) {
      case 'gemini':
        return await callGemini(apiKey, prompt);
      case 'openai':
        return await callOpenAI(apiKey, prompt);
      case 'anthropic':
        return await callAnthropic(apiKey, prompt);
      case 'claude-cli':
        return await callClaudeCli(prompt);
      case 'codex-cli':
        return await callCodexCli(prompt);
      case 'opencode-cli':
        return await callOpenCodeCli(prompt);
      default:
        return null;
    }
  } catch (err) {
    lastError = {
      provider,
      status: 0,
      message: err instanceof Error ? err.message : 'Network error',
      rateLimited: false,
      at: new Date().toISOString(),
    };
    return null;
  }
}

/** Tries the primary provider first; if it fails (and a fallback is actually configured —
 * `fallbackProvider` is null when the user hasn't set one), tries the fallback and returns
 * whichever succeeded. The main reason this exists: an API key failing (expired, quota
 * exhausted) shouldn't silently stop News ranking or a digest from working at all when a CLI
 * provider is available as a fallback — see structure.md's AI section for the full provider list
 * and which features use fallback today. */
export async function callAIWithFallback(
  primaryProvider: AiProviderId,
  primaryKey: string,
  fallbackProvider: AiProviderId | null,
  fallbackKey: string,
  prompt: string
): Promise<string | null> {
  const primaryResult = await callAI(primaryProvider, primaryKey, prompt);
  if (primaryResult !== null) return primaryResult;
  if (!fallbackProvider || fallbackProvider === primaryProvider) return null;
  return callAI(fallbackProvider, fallbackKey, prompt);
}
