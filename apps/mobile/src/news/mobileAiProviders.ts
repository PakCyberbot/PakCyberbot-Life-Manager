// Which AI the phone uses. A phone can't run the desktop's command-line tools or reach a model on
// that computer, so when one of those is chosen it uses whichever online service has a key.

import { callApiProvider, modelSettingKey, type ApiProviderId } from '@life-manager/core/src/ai/apiProviders';

const ONLINE = ['gemini', 'openai', 'anthropic'] as const;

export interface MobileAi {
  provider: ApiProviderId;
  apiKey: string;
  model?: string;
}

/** The AIs that can be used here, the preferred one first. */
export async function mobileAis(getSetting: (key: string) => Promise<string | null>): Promise<MobileAi[]> {
  const chosen = [(await getSetting('aiProvider')) || 'gemini', await getSetting('aiFallbackProvider')];
  const usable: MobileAi[] = [];
  for (const provider of ONLINE) {
    const apiKey = await getSetting(`${provider}ApiKey`);
    if (apiKey) usable.push({ provider, apiKey, model: (await getSetting(modelSettingKey(provider))) || undefined });
  }
  const rank = (ai: MobileAi) => (chosen.indexOf(ai.provider) + chosen.length + 1) % (chosen.length + 1);
  usable.sort((a, b) => rank(a) - rank(b));
  const picked = usable.filter((ai) => chosen.includes(ai.provider));
  return picked.length ? picked : usable.slice(0, 1);
}

/** The first answer, trying each in turn. */
export async function askMobileAi(ais: MobileAi[], prompt: string): Promise<{ text: string } | { text: null; error: string }> {
  let error = 'No AI provider configured. Add an API key in Settings on the desktop app, then sync.';
  for (const ai of ais) {
    const reply = await callApiProvider(ai.provider, ai.apiKey, prompt, ai.model);
    if (reply.text !== null) return { text: reply.text };
    error = reply.failure.rateLimited ? 'The AI usage limit is reached. Try again later.' : reply.failure.message;
  }
  return { text: null, error };
}
