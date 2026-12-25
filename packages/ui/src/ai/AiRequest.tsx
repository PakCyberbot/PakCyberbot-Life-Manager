import { useEffect, useState } from 'react';
import { ChevronDown, Lock, Send, Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { getApi, type AiTarget } from '@life-manager/core';
import { AI_PROVIDER_LABEL } from '@life-manager/shared';
import { Button } from '../components/ui/Button';

/** Asks the AI once. `prompt` is shown word for word on request, along with who it goes to, so
 * nobody has to guess what leaves the computer. */
export function AiRequest({
  prompt,
  label,
  disabled = false,
  onAnswer,
}: {
  prompt: string;
  label: string;
  disabled?: boolean;
  /** Return false when the answer couldn't be used. */
  onAnswer: (text: string) => boolean | void | Promise<boolean | void>;
}) {
  const [target, setTarget] = useState<AiTarget | null | undefined>(undefined);
  const [showing, setShowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void getApi()
      .ai.target()
      .then((t) => current && setTarget(t));
    return () => void (current = false);
  }, []);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const reply = await getApi().ai.ask(prompt);
      if (!reply.ok) setError(reply.error);
      else if ((await onAnswer(reply.text)) === false) setError('The answer came back in a form this app could not read. Try again.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (target === undefined) return null;
  if (!target) return <p className="rounded-lg bg-background px-3 py-2.5 text-sm text-muted">This needs an AI provider. Set one up in Settings on the desktop app.</p>;
  const names = [target.provider, target.fallback].filter((p) => p !== null).map((p) => AI_PROVIDER_LABEL[p]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button onClick={() => void send()} disabled={disabled || busy}>
          {busy ? <Sparkles size={15} className="animate-pulse" /> : <Send size={15} />}
          {busy ? 'Thinking…' : label}
        </Button>
        <button type="button" onClick={() => setShowing(!showing)} aria-expanded={showing} className="flex items-center gap-1 py-1 text-xs text-muted hover:text-foreground">
          <ChevronDown size={13} className={clsx('transition-transform', showing && 'rotate-180')} />
          {showing ? 'Hide what is sent' : 'See exactly what is sent'}
        </button>
      </div>
      <p className="flex items-start gap-1.5 text-xs text-muted">
        <Lock size={12} className="mt-0.5 shrink-0" />
        {target.local ? 'Answered by Ollama on this computer. Nothing leaves it.' : `Goes to ${names[0]}${names[1] ? `, or to ${names[1]} if that fails` : ''}.`}
        {busy && ' This can take up to a minute.'}
      </p>
      {showing && <pre className="max-h-64 select-text overflow-auto whitespace-pre-wrap rounded-lg bg-background p-3 font-mono text-[11px] leading-relaxed [overflow-wrap:anywhere]">{prompt}</pre>}
      {error && (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}
