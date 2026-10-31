'use client';

import { useEffect, useState } from 'react';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { BatchSummary } from './BatchList';

// The user's active batches and the start time of each one's next scheduled class.
export function useBatches() {
  const { request } = useAuth();
  const [batches, setBatches] = useState<BatchSummary[] | null>(null);
  const [nextClass, setNextClass] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await request<{ batches: BatchSummary[] }>('/batches?status=active');
        if (cancelled) return;
        setBatches(res.batches);
        const entries = await Promise.all(
          res.batches.map(async (b) => {
            const s = await request<{ sessions: { startsAt: string; status: string }[] }>(
              `/batches/${b.id}/sessions`,
            );
            return [b.id, s.sessions.find((x) => x.status === 'scheduled')?.startsAt] as const;
          }),
        );
        if (!cancelled) setNextClass(Object.fromEntries(entries));
      } catch (err) {
        if (!cancelled) setError(describeError(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [request]);

  return { batches, nextClass, error };
}
