import { Copy, ExternalLink } from 'lucide-react';
import { copyErrorDetails, getApi, showToast } from '@life-manager/core';
import { REPO_URL } from '@life-manager/shared';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';

export function CopyErrorButton() {
  const copy = async () => {
    try {
      await copyErrorDetails();
      showToast('Copied. Paste it into your bug report.', { tone: 'success' });
    } catch {
      showToast("Couldn't copy. Click inside the app, then try again.", { tone: 'error' });
    }
  };
  return (
    <Button size="sm" variant="outline" onClick={() => void copy()}>
      <Copy size={14} /> Copy error details
    </Button>
  );
}

/** Used by both apps. */
export function HelpCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Help &amp; feedback</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted">
          Something went wrong? Copy the details, then paste them into a report on GitHub. They hold the last errors and the app&apos;s version, not your data.
          Reports are public, so have a look before you send one.
        </p>
        <div className="flex flex-wrap gap-2">
          <CopyErrorButton />
          <Button size="sm" variant="outline" onClick={() => void getApi().system.openExternal(`${REPO_URL}/issues`)}>
            <ExternalLink size={14} /> Report a bug
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
