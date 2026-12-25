// android/.../ShareIntentPlugin.java: what other apps send here through Android's Share sheet.

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface SharedFile {
  /** In the app's own storage; the app decides whether to keep it. */
  fileName: string;
  path: string;
  /** What the other app called it; may be empty. */
  name: string;
  mimeType: string;
}

export type Shared = { text?: string; error?: string } & Partial<SharedFile>;

export const ShareIntent = registerPlugin<{
  /** Also delivers a share that started the app. */
  addListener(event: 'shared', listener: (event: Shared) => void): Promise<PluginListenerHandle>;
}>('ShareIntent');
