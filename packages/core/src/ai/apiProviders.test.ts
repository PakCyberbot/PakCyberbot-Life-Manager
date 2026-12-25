import { afterEach, describe, expect, it, vi } from 'vitest';
import { callApiProvider, listApiModels } from './apiProviders';

type Call = { url: string; init: RequestInit };
function serve(...replies: { status?: number; body: unknown }[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const { status = 200, body } = replies[Math.min(calls.length, replies.length) - 1];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  });
  return calls;
}
const sent = (c: Call) => JSON.parse(c.init.body as string);
afterEach(() => vi.unstubAllGlobals());

describe('callApiProvider', () => {
  it('reads an answer from each service', async () => {
    serve({ body: { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'Hi' }] } }] } });
    expect(await callApiProvider('gemini', 'k', 'q')).toEqual({ text: 'Hi' });
    serve({ body: { choices: [{ message: { content: 'Hi' } }] } });
    expect(await callApiProvider('openai', 'k', 'q')).toEqual({ text: 'Hi' });
    serve({ body: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Hi' }] } });
    expect(await callApiProvider('anthropic', 'k', 'q')).toEqual({ text: 'Hi' });
  });

  it('uses the chosen model, and never puts a key in the address', async () => {
    const calls = serve({ body: { candidates: [] } });
    await callApiProvider('gemini', 'secret', 'q', 'gemini-x');
    expect(calls[0].url).toContain('/models/gemini-x:generateContent');
    expect(calls[0].url).not.toContain('secret');
  });

  it('counts a refusal or an empty answer as a failure, so the fallback gets a turn', async () => {
    serve({ body: { stop_reason: 'refusal', content: [] } });
    expect((await callApiProvider('anthropic', 'k', 'q')).failure?.message).toMatch(/declined/);
    serve({ body: { choices: [{ message: { content: '' } }] } });
    expect((await callApiProvider('openai', 'k', 'q')).failure?.message).toMatch(/empty/);
  });

  it('tells a usage limit from other errors', async () => {
    serve({ status: 429, body: { error: { message: 'Slow down' } } });
    expect((await callApiProvider('openai', 'k', 'q')).failure).toEqual({ status: 429, message: 'Slow down', rateLimited: true });
    serve({ status: 401, body: { error: { message: 'Bad key' } } });
    expect((await callApiProvider('openai', 'k', 'q')).failure).toMatchObject({ message: 'Bad key', rateLimited: false });
  });
});

describe('Ollama', () => {
  it('uses the first installed model, asks for room for the prompt and hides its thinking', async () => {
    const calls = serve({ body: { models: [{ name: 'nomic-embed-text' }, { name: 'llama3.2' }] } }, { body: { message: { content: '<think>hm</think>Hi' } } });
    expect(await callApiProvider('ollama', 'http://localhost:11434/', 'x'.repeat(30_000))).toEqual({ text: 'Hi' });
    expect(calls[1].url).toBe('http://localhost:11434/api/chat');
    expect(sent(calls[1])).toMatchObject({ model: 'llama3.2', stream: false, options: { num_ctx: 12048 } });
  });
  it('says plainly when it is off or has no model', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('fetch failed')));
    expect((await callApiProvider('ollama', '', 'q')).failure?.message).toMatch(/not answering/);
    serve({ body: { models: [] } });
    expect((await callApiProvider('ollama', '', 'q')).failure?.message).toMatch(/no model/);
  });
});

it('lists only models that write text', async () => {
  serve({ body: { data: [{ id: 'gpt-old', created: 1 }, { id: 'gpt-new', created: 2 }, { id: 'gpt-image-1', created: 3 }, { id: 'whisper', created: 4 }] } });
  expect((await listApiModels('openai', 'k')).models.map((m) => m.id)).toEqual(['gpt-new', 'gpt-old']);
});
