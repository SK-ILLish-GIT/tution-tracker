'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/lib/auth';

// Only protected routes wait for the session. Login and public pages remain available.
export function SessionLoading() {
  const { retryAt, retrySession } = useAuth();
  if (retryAt === null) {
    return (
      <main className="mx-auto max-w-lg p-6" role="status">
        Loading…
      </main>
    );
  }
  return <SessionRecovery retryAt={retryAt} onRetry={retrySession} />;
}

export function SessionRecovery({ retryAt, onRetry }: { retryAt: number; onRetry: () => void }) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  useEffect(() => {
    if (seconds === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  return (
    <main className="mx-auto max-w-md p-6">
      <Card className="space-y-4 p-6">
        <h1 className="text-xl">Unable to reconnect</h1>
        <p role="alert" className="text-sm text-muted-foreground">
          We couldn’t verify your session. Check your connection and try again.
        </p>
        <Button className="w-full" disabled={seconds > 0} onClick={onRetry}>
          {seconds > 0 ? `Try again in ${seconds}s` : 'Try again'}
        </Button>
      </Card>
    </main>
  );
}
