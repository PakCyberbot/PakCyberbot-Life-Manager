// Every AI call on the desktop goes through callAI(). The services reached over HTTP (Gemini,
// OpenAI, Anthropic, and Ollama on this computer) live in packages/core/src/ai/apiProviders.ts,
// shared with the phone; this file adds the command-line tools.
//
// There is no supported way for another app to use a ChatGPT Plus or Claude Pro/Max subscription,
// and imitating their web apps would break their terms. The CLI providers are different: they run
// a tool the user installed and signed in to themselves (claude, codex, opencode).

import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { API_PROVIDER_IDS, callApiProvider, listApiModels, looksRateLimited, type AiModel, type ApiProviderId } from '@life-manager/core/src/ai/apiProviders';
import { CLI_PROVIDER_IDS, parseLenientJson, type AiProviderId } from '@life-manager/shared';

export { parseLenientJson, type AiProviderId };

const isApiProvider = (provider: AiProviderId): provider is ApiProviderId => (API_PROVIDER_IDS as string[]).includes(provider);
export const isCliProvider = (provider: AiProviderId): boolean => CLI_PROVIDER_IDS.includes(provider);

const CLI_TIMEOUT_MS = 180_000;

// callAI answers with text or null, which every feature relies on. Why the last call failed is
// kept here for whoever wants to say so.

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

function recordCliFailure(provider: AiProviderId, message: string): void {
  lastError = { provider, status: 0, message: message.slice(0, 300), rateLimited: looksRateLimited(0, message), at: new Date().toISOString() };
}

/** Runs a CLI and hands back what happened, leaving each caller to judge it: opencode exits 1 while
 * still printing a useful reason. Learned the hard way:
 * - cross-spawn, not execFile: opencode is only an `opencode.cmd` on Windows, which execFile can't
 *   find, and `shell: true` would paste the user's text into a command line unescaped.
 * - The prompt always goes in over stdin. As an argument, cmd.exe cuts it at the first line break,
 *   and Windows allows only about 32,000 characters in a command line.
 * - stdin must be closed, or codex waits for more forever.
 * - PWD and OLDPWD are dropped: opencode believes a stale one over the real working folder. */
async function runCli(
  command: string,
  args: string[],
  cwd: string,
  stdin = ''
): Promise<{ spawnError: string | null; code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }> {
  const { default: spawn } = await import('cross-spawn');
  const maxBuffer = 10 * 1024 * 1024;
  const env = { ...process.env };
  delete env.PWD;
  delete env.OLDPWD;
  return new Promise((resolve) => {
    const child = spawn(command, args, { timeout: CLI_TIMEOUT_MS, cwd, env });
    child.stdout?.setEncoding('utf-8');
    child.stderr?.setEncoding('utf-8');
    let stdout = '';
    let stderr = '';
    let overflowed = false;
    child.stdout?.on('data', (chunk: string) => {
      if (overflowed) return;
      stdout += chunk;
      if (stdout.length > maxBuffer) overflowed = true;
    });
    child.stderr?.on('data', (chunk: string) => {
      if (overflowed) return;
      stderr += chunk;
      if (stderr.length > maxBuffer) overflowed = true;
    });
    child.on('error', (err) => resolve({ spawnError: err.message, code: null, signal: null, stdout, stderr }));
    child.on('close', (code, signal) => {
      if (overflowed) resolve({ spawnError: 'CLI output exceeded the buffer limit', code, signal, stdout, stderr });
      else if (signal) resolve({ spawnError: `CLI was killed by signal ${signal} (likely timed out)`, code, signal, stdout, stderr });
      else resolve({ spawnError: null, code, signal, stdout, stderr });
    });
    // A tool that quits early closes the pipe; its exit code says why.
    child.stdin?.on('error', () => {});
    child.stdin?.end(stdin);
  });
}

/** Text only: no tools and no MCP servers, since prompts can hold a web page's or a book's text. */
async function callClaudeCli(prompt: string, model?: string): Promise<string | null> {
  const args = ['-p', '--restricted', '--strict-mcp-config', '--tools', '', '--output-format', 'json'];
  if (model) args.push('--model', model);
  const { spawnError, code, stdout, stderr } = await runCli('claude', args, tmpdir(), prompt);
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

/** In a read-only sandbox and an empty folder, so it never sees the user's files. `-o` writes just
 * the final answer; `-` reads the prompt from stdin. */
async function callCodexCli(prompt: string, model?: string): Promise<string | null> {
  const scratchDir = fs.mkdtempSync(path.join(tmpdir(), 'life-manager-codex-'));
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
      ...(model ? ['--model', model] : []),
      '-',
    ], scratchDir, prompt);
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

/** opencode has no flag for "text only", and by default runs commands and edits files anywhere
 * without asking. Prompts can hold a web page's text, so it runs in a folder whose own config denies
 * every tool. Versions 1 and 2 spell that differently. */
async function textOnlyFolder(): Promise<string> {
  const folder = path.join(tmpdir(), 'life-manager-opencode');
  const { stdout } = await runCli('opencode', ['--version'], tmpdir());
  const old = /(\d+)\.\d+\.\d+/.exec(stdout)?.[1] === '1';
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'opencode.json'), JSON.stringify(old ? { permission: { '*': 'deny' } } : { permissions: [{ action: '*', resource: '*', effect: 'deny' }] }));
  return folder;
}

/** Prints one JSON event per line; the answer is every text part joined. The exit code alone means
 * nothing here, since the reason for a failure is in those events. */
async function callOpenCodeCli(prompt: string, model?: string): Promise<string | null> {
  const args = ['run', '--format', 'json'];
  if (model) args.push('--model', model);
  const { spawnError, stdout } = await runCli('opencode', args, await textOnlyFolder(), prompt);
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

async function listOpenCodeModels(): Promise<{ models: AiModel[]; error?: string }> {
  const { spawnError, code, stdout } = await runCli('opencode', ['models'], tmpdir());
  if (spawnError || code !== 0) return { models: [], error: 'opencode did not answer. Make sure it is installed and signed in.' };
  return { models: stdout.split('\n').map((l) => l.trim()).filter(Boolean).map((id) => ({ id, label: id })) };
}

/** What can be picked for a provider. Codex has no list to offer; its model is typed in. */
export async function listModels(provider: AiProviderId, key: string): Promise<{ models: AiModel[]; error?: string }> {
  if (isApiProvider(provider)) return listApiModels(provider, key);
  if (provider === 'opencode-cli') return listOpenCodeModels();
  // Names the claude command itself understands; each means the newest of its kind.
  if (provider === 'claude-cli') return { models: ['opus', 'sonnet', 'haiku'].map((id) => ({ id, label: `Newest ${id[0].toUpperCase()}${id.slice(1)}` })) };
  return { models: [] };
}

/** The model's raw text, or null on any failure; never throws. `apiKey` is Ollama's address for
 * Ollama, and unused by the CLIs. No `model` means the provider's default. */
export async function callAI(provider: AiProviderId, apiKey: string, prompt: string, model?: string): Promise<string | null> {
  if (isApiProvider(provider)) {
    const reply = await callApiProvider(provider, apiKey, prompt, model);
    lastError = reply.failure ? { provider, ...reply.failure, at: new Date().toISOString() } : null;
    return reply.text;
  }
  try {
    if (provider === 'claude-cli') return await callClaudeCli(prompt, model);
    if (provider === 'codex-cli') return await callCodexCli(prompt, model);
    return await callOpenCodeCli(prompt, model);
  } catch (err) {
    recordCliFailure(provider, err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Tries the fallback provider, if one is set, when the first one fails. */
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
