'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError, describeError } from '@/lib/api';

interface Found {
  slug: string;
}

// A student types the code their teacher gave them and goes to that tuition's page, where they ask to join.
export function JoinCodeBox() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) return setError('Enter the code your teacher gave you.');
    setBusy(true);
    setError(null);
    try {
      const found = await api<Found>(`/public/join/${clean}`);
      router.push(`/${found.slug}`);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 404
          ? 'No tuition found. Check the code.'
          : describeError(err),
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={find} className="space-y-2">
      <label htmlFor="join-code" className="text-sm font-medium">
        Got a code from your teacher?
      </label>
      <div className="flex gap-2">
        <Input
          id="join-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            setError(null);
          }}
          placeholder="ABCD2345"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          className="font-mono tracking-widest"
          aria-describedby="join-code-error"
        />
        <Button disabled={busy}>{busy ? 'Finding…' : 'Find'}</Button>
      </div>
      <div id="join-code-error" role="alert" className="min-h-5 text-sm text-destructive">
        {error}
      </div>
    </form>
  );
}
