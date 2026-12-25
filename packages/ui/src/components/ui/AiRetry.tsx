import { AlertTriangle, Sparkles } from 'lucide-react';
import { Button } from './Button';

/** Shown where an AI answer is missing: the real reason if the call failed, and a way to ask again. */
export function AiRetry({ message, failed, onRetry }: { message: string; failed: boolean; onRetry: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-background px-3 py-2 text-xs text-muted">
      {failed && <AlertTriangle size={13} className="shrink-0 text-amber-500" />}
      <span className="line-clamp-3 min-w-0 flex-1" title={message}>
        {message}
      </span>
      <Button size="sm" variant="ghost" onClick={onRetry} className="shrink-0 !text-xs">
        <Sparkles size={12} /> {failed ? 'Retry' : 'Ask AI'}
      </Button>
    </div>
  );
}
