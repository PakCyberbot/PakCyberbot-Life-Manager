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

/** Why the last AI call failed, in words fit to show, or null if the provider did answer. */
export function describeLastAiError(): string | null {
  if (!lastError) return null;
  if (lastError.rateLimited) return 'The AI usage limit is reached. Try again later, or switch provider in Settings.';
  if (lastError.status === 401 || lastError.status === 403) return 'The AI provider refused the API key. Check it in Settings.';
  // Providers answer with JSON; pull out the sentence meant for people.
  const sentence = /"message"\s*:\s*"((?:[^"\\]|\\.)+)/.exec(lastError.message)?.[1]?.replace(/\\n/g, ' ').replace(/\\(.)/g, '$1');
  return sentence ?? lastError.message;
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
 * 120s hang before finding this fix, not a timeout tuning issue.
 *
 * All three go through `runCli` (below), built on `cross-spawn` rather than raw `execFile`. Real
 * bug found live: a bare `execFile('opencode', ...)` failed with `spawn opencode ENOENT` even
 * though `opencode` resolves fine from a real shell — `claude`/`codex` happened to still work
 * without this because this machine also has a real `claude.exe`/`codex.exe` on PATH (Windows'
 * CreateProcess implicitly tries appending `.exe`, nothing else), but `opencode` is npm-only here,
 * installed as `opencode.cmd` with no `.exe` counterpart, and CreateProcess never tries
 * `.cmd`/`.bat` extensions on its own. The first fix tried was `shell: true`, which does resolve
 * `.cmd` shims — but Node itself flags that as unsafe (a deprecation warning: shell:true
 * concatenates args into the command line unescaped, not a real argv array), and this app's
 * prompts can contain user-typed text (a custom News category's own "what's relevant" prompt, the
 * Entertainment prompt override) that would then need its own shell-metacharacter escaping to stay
 * safe — exactly the kind of hand-rolled escaping that's easy to get subtly wrong. `cross-spawn`
 * (what npm itself uses internally) solves this properly: it resolves Windows .cmd/.bat shims and
 * passes arguments as a real argv array, with no shell parsing of their contents at all.
 *
 * `runCli` also strips `PWD`/`OLDPWD` from the spawned child's environment. Real bug found live,
 * separate from the .cmd resolution one above: `opencode` trusts a `PWD` env var over the real
 * Windows working directory if one is present, and this app's own dev environment (this machine's
 * shell tooling has a Git-Bash/MSYS heritage) can leave a stale, POSIX-style `PWD` (e.g.
 * `/c/Users/.../PakCyberbot's LIFE Manager/apps/desktop`) sitting in `process.env`, inherited by
 * Electron's main process and then by anything it spawns. opencode tried to `cd` to that exact
 * string and failed outright — first suspected to be about the apostrophe in this repo's own
 * folder name (a real, separate class of Windows path gotcha this repo already has other
 * instances of), but confirmed by elimination it's specifically the stale `PWD`: the identical
 * command, run from a shell with no `PWD` set at all, uses the real OS working directory with no
 * issue, apostrophe or not. `claude`/`codex` don't read `PWD`, so this is a no-op for them, but
 * it's cheap enough to apply to every CLI spawn rather than just opencode's.
 *
 * `stdin`, when given, is written to the child and the pipe then closed — otherwise the pipe is
 * just closed immediately with nothing written (the default; see the stdin-hang comment above for
 * why closing it at all matters). This exists specifically for `callOpenCodeCli`: a real, much
 * subtler bug than the `.cmd`-resolution one above, found only once real multi-line prompts (every
 * actual prompt in this app — a list of headlines, formatting instructions, always several lines)
 * were tested against opencode specifically. Passing the prompt as a normal trailing argv element
 * — which works fine for `claude`/`codex`, both real `.exe`s with no shell involved — silently
 * **truncates it at the first newline** for opencode, because `opencode.cmd` has no `.exe`
 * counterpart (see above) and `cross-spawn` therefore routes the whole invocation through
 * `cmd.exe /d /s /c "..."`, which builds one command-line string; a literal newline inside an
 * argument breaks cmd.exe's own line-based parsing before opencode's own argv handling ever sees
 * it. The failure mode was maximally confusing: `callOpenCodeCli` ran, returned real text, even
 * valid JSON sometimes — just the model's own confused reply to "Here are recent news headlines:"
 * with nothing after the colon, which looked exactly like a model-quality/free-tier-limitation
 * problem (and was treated as exactly that for a while) rather than a transport bug. Confirmed by
 * reproducing the exact failure with a short script matching this function's own spawn call
 * (`cwd`/`env` included) and then confirming the fix: give `opencode run` no positional message
 * argument at all, and feed the whole prompt over stdin instead — a path that was already right
 * there (this function already pipes stdin, just closing it unused) and sidesteps cmd.exe's
 * command-line construction entirely, since stdin isn't part of the command line. `claude`/`codex`
 * don't need this (no `.cmd` involved, so no command-line reconstruction to break), so they keep
 * passing the prompt as a normal argument.
 *
 * Returns the raw spawn outcome, deliberately undecided about what counts as "failed" — that
 * varies per CLI (see callOpenCodeCli's own comment: a non-zero exit there still carries a useful
 * diagnostic on stdout that a generic "non-zero exit = failure" shortcut would have discarded
 * before the caller ever got to look at it, a real bug this shape was written to avoid repeating).
 * Only a genuine spawn-level problem (the executable not found, a timeout kill, output over the
 * buffer cap) is surfaced as `spawnError` — everything else (exit code, signal, stdout, stderr) is
 * handed back raw for each caller to interpret in its own CLI's terms. */
async function runCli(
  command: string,
  args: string[],
  cwd?: string,
  stdin?: string
): Promise<{ spawnError: string | null; code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }> {
  const { default: spawn } = await import('cross-spawn');
  const maxBuffer = 10 * 1024 * 1024;
  const env = { ...process.env };
  delete env.PWD;
  delete env.OLDPWD;
  return new Promise((resolve) => {
    const child = spawn(command, args, { timeout: CLI_TIMEOUT_MS, cwd, env });
    let stdout = '';
    let stderr = '';
    let overflowed = false;
    child.stdout?.on('data', (chunk: Buffer) => {
      if (overflowed) return;
      stdout += chunk.toString('utf-8');
      if (stdout.length > maxBuffer) overflowed = true;
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (overflowed) return;
      stderr += chunk.toString('utf-8');
      if (stderr.length > maxBuffer) overflowed = true;
    });
    child.on('error', (err) => resolve({ spawnError: err.message, code: null, signal: null, stdout, stderr }));
    child.on('close', (code, signal) => {
      if (overflowed) resolve({ spawnError: 'CLI output exceeded the buffer limit', code, signal, stdout, stderr });
      else if (signal) resolve({ spawnError: `CLI was killed by signal ${signal} (likely timed out)`, code, signal, stdout, stderr });
      else resolve({ spawnError: null, code, signal, stdout, stderr });
    });
    if (stdin) child.stdin?.write(stdin);
    child.stdin?.end();
  });
}

async function callClaudeCli(prompt: string): Promise<string | null> {
  const { spawnError, code, stdout, stderr } = await runCli('claude', ['-p', '--restricted', '--output-format', 'json', prompt]);
  if (spawnError || code !== 0) {
    recordCliFailure('claude-cli', stderr || spawnError || `claude CLI exited with code ${code}`);
    return null;
  }
  try {
    const parsed = JSON.parse(stdout) as { result?: string; is_error?: boolean };
    if (parsed.is_error || typeof parsed.result !== 'string') {
      recordCliFailure('claude-cli', 'claude CLI reported an error result');
      return null;
    }
    lastError = null;
    return parsed.result;
  } catch {
    recordCliFailure('claude-cli', 'Could not parse claude CLI output as JSON');
    return null;
  }
}

/** `codex exec` in a read-only sandbox, pointed at a scratch directory so it never touches this
 * app's or the user's real project files, with its final message written to a temp file via
 * -o/--output-last-message — the documented, clean way to get just the answer text rather than
 * scraping it out of the interactive transcript. --skip-git-repo-check since the scratch dir is
 * never a git repo. Confirmed live against a real installed `codex` CLI. */
async function callCodexCli(prompt: string): Promise<string | null> {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-manager-codex-'));
  const outFile = path.join(scratchDir, 'output.txt');
  try {
    const { spawnError, code, stderr } = await runCli('codex', [
      'exec',
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '-C',
      scratchDir,
      '-o',
      outFile,
      prompt,
    ]);
    if (spawnError || code !== 0) {
      recordCliFailure('codex-cli', stderr || spawnError || `codex CLI exited with code ${code}`);
      return null;
    }
    if (!fs.existsSync(outFile)) {
      recordCliFailure('codex-cli', 'codex CLI produced no output file');
      return null;
    }
    const text = fs.readFileSync(outFile, 'utf-8').trim();
    lastError = null;
    return text || null;
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
}

/** `opencode run --format json` streams one JSON event per line (JSONL) rather than a single
 * result object. Spawned with `cwd` pointed at the OS temp dir rather than this app's own working
 * directory, as extra insurance alongside `runCli`'s own `PWD`/`OLDPWD` stripping (see that
 * function's comment for the real root cause this was chasing — a stale env var, not the
 * directory's own apostrophe, which turned out to be a red herring).
 *
 * `model`, when set (from Settings' model picker, fetched live via `listOpenCodeModels` below),
 * is passed as `--model <model>` — opencode's account on this machine defaulted to a model whose
 * free-tier quota exhausts fast, so picking a different one from the real list is a genuine,
 * useful lever, not a cosmetic option.
 *
 * Confirmed live that the CLI itself runs and emits this shape, but a real successful run's own
 * event shape could *not* be confirmed live during development (this machine's opencode account
 * had already hit its own free-tier usage limit, a 429-style
 * `provider.free-limit` error, independent of this app's own three API providers entirely).
 * Implemented from opencode's documented event stream instead: scans every line for any `text`
 * field on a message/part-type event and concatenates them, which degrades harmlessly (an empty
 * result, not a crash) if a future opencode version's event shape differs from this. Treat this
 * path as the least battle-tested of the three CLI providers until it's actually exercised with a
 * working opencode account.
 *
 * Deliberately does NOT bail out on a non-zero exit code before scanning stdout — a real bug
 * found live: opencode can exit 1 while still writing a genuinely useful `{"type":"error",...}`
 * JSONL event to stdout (e.g. a free-tier usage-limit error) explaining exactly what went wrong,
 * and bailing early on the exit code alone threw that diagnostic away, surfacing nothing but the
 * useless "CLI exited with code 1". Only a true spawn-level failure (the executable missing,
 * killed by a timeout) skips straight to failure with no stdout to look at. */
async function callOpenCodeCli(prompt: string, model?: string): Promise<string | null> {
  const os = await import('node:os');
  const args = ['run', '--format', 'json'];
  if (model) args.push('--model', model);
  // No positional message argument here, deliberately — see runCli's own comment on `stdin` for
  // why: passing the prompt as a trailing argv element truncates it at its first newline once
  // cross-spawn routes the call through cmd.exe for opencode's .cmd shim. Feeding it over stdin
  // instead sidesteps that entirely.
  const { spawnError, stdout } = await runCli('opencode', args, os.tmpdir(), prompt);
  if (spawnError) {
    recordCliFailure('opencode-cli', spawnError);
    return null;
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
    return texts.join('');
  }
  if (!sawError) recordCliFailure('opencode-cli', 'No text content found in opencode CLI output');
  return null;
}

/** `opencode models` prints one `provider/model` id per line of plain text (confirmed live — not
 * JSON, unlike `opencode run`'s own `--format json`) — the live list of models this opencode
 * installation/account can actually use right now. Fetched fresh for Settings' model picker
 * rather than hardcoded, since what's available depends on the user's own opencode account and
 * will change over time. Returns an empty array (never throws) on any failure — the picker just
 * shows nothing to choose from rather than breaking Settings. */
export async function listOpenCodeModels(): Promise<string[]> {
  const os = await import('node:os');
  const { spawnError, code, stdout } = await runCli('opencode', ['models'], os.tmpdir());
  if (spawnError || code !== 0) return [];
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Every AI feature here asks the model for "ONLY a JSON object/array" and then does
 * `JSON.parse(text.match(/\{...\}|\[...\]/)[0])` — fine for the three API providers' models, but a
 * real bug found live against a specific opencode free-tier model (`opencode/big-pickle`): it
 * reliably answered with valid *JavaScript object-literal* syntax instead of strict JSON —
 * `[{index: 1, summary: "..."}]`, unquoted keys — which `JSON.parse` rejects outright. Every
 * caller's own try/catch swallowed that as a generic parse failure and silently fell back to
 * unranked/unsummarized raw results, with nothing in the UI or logs pointing at *why* — confirmed
 * live: News kept coming back with every summary null, traced only by replaying the exact same
 * prompt directly against the CLI and reading its raw output.
 *
 * `parseLenientJson` tries a real `JSON.parse` first (the overwhelmingly common case, and the
 * fast path) and only falls back to repairing unquoted object keys — `([{,]\s*)(identifier)\s*:` →
 * add quotes — if that fails, since the repair itself is unnecessary work otherwise. The repair
 * regex is string-literal-aware (alternates against a full `"...".match` first) specifically so it
 * never rewrites something that merely *looks* like a bare key sitting inside an already-quoted
 * string value (e.g. a summary sentence that happens to contain "Note, foo: bar") — confirmed with
 * a standalone test against exactly that shape before wiring this in. Returns null (never throws)
 * if even the repaired text won't parse, so every caller's existing "fall back to raw/unranked"
 * behavior on a null result is unchanged — this only *reduces* how often that fallback fires. */
export function parseLenientJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    // fall through to the repair attempt below
  }
  const repaired = text.replace(/"(?:[^"\\]|\\.)*"|([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:/g, (whole, pre: string | undefined, key: string | undefined) => {
    if (pre === undefined) return whole; // matched a string literal — leave its contents untouched
    return `${pre}${JSON.stringify(key)}:`;
  });
  try {
    return JSON.parse(repaired) as T;
  } catch {
    return null;
  }
}

/** Returns the model's raw text reply, or null on any failure (bad key, rate limit, network, a CLI
 * provider not installed/signed in, etc.) — callers should degrade gracefully, never throw the
 * user out of a flow over an optional AI feature. `apiKey` is ignored for CLI providers (they use
 * their own CLI's own local sign-in, never a key this app holds). `model`, when given, is only
 * meaningful for `opencode-cli` today — `claude`/`codex` don't expose an equivalent "list the
 * models I can actually use" command to build a picker from, so Settings only offers one for
 * opencode; it's accepted here (rather than opencode-specific) so the shape stays uniform. */
export async function callAI(provider: AiProviderId, apiKey: string, prompt: string, model?: string): Promise<string | null> {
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
        return await callOpenCodeCli(prompt, model);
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
  prompt: string,
  primaryModel?: string,
  fallbackModel?: string
): Promise<string | null> {
  const primaryResult = await callAI(primaryProvider, primaryKey, prompt, primaryModel);
  if (primaryResult !== null) return primaryResult;
  if (!fallbackProvider || fallbackProvider === primaryProvider) return null;
  return callAI(fallbackProvider, fallbackKey, prompt, fallbackModel);
}
