import { useEffect, useState } from 'react';
import { hasSampleData, removeSampleData } from '@life-manager/core';
import { Button } from '../ui/Button';
import { Card, CardContent } from '../ui/Card';

/** Only there while sample data is. */
export function SampleDataCard() {
  const [present, setPresent] = useState(false);
  useEffect(() => void hasSampleData().then(setPresent), []);
  if (!present) return null;
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 !pt-5 text-sm">
        <span>You're using sample data. Removing it leaves everything you added yourself.</span>
        <Button size="sm" variant="outline" onClick={() => void removeSampleData().then(() => setPresent(false))}>
          Remove sample data
        </Button>
      </CardContent>
    </Card>
  );
}
