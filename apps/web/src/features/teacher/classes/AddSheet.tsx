'use client';

import { CalendarOff, CalendarPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Mode = 'menu' | 'extra' | 'holiday';

const selectClass =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// The + on the Classes tab: add an extra class or a holiday, without leaving the page.
export function AddSheet({
  open,
  onOpenChange,
  date,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  date: string;
  onDone: () => void;
}) {
  const { request } = useAuth();
  const [mode, setMode] = useState<Mode>('menu');
  const [batches, setBatches] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setMode('menu');
      request<{ batches: { id: string; name: string }[] }>('/batches?status=active')
        .then((r) => setBatches(r.batches))
        .catch(() => undefined);
    }
  }, [open, request]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    try {
      if (mode === 'extra') {
        await request(`/batches/${v.batchId}/sessions`, {
          body: {
            startsAt: new Date(`${v.date}T${v.time}`).toISOString(),
            durationMin: Number(v.durationMin),
          },
        });
        toast.success('Extra class added');
      } else {
        await request('/holidays', {
          body: { date: v.date, name: v.name, batchId: v.batchId || undefined },
        });
        toast.success('Holiday added. Classes that day are cancelled');
      }
      onOpenChange(false);
      onDone();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-2xl">
        <SheetHeader>
          <SheetTitle>
            {mode === 'menu'
              ? 'Add to your classes'
              : mode === 'extra'
                ? 'Extra class'
                : 'Add holiday'}
          </SheetTitle>
          <SheetDescription className="sr-only">Choose what to add</SheetDescription>
        </SheetHeader>

        {mode === 'menu' ? (
          <div className="mt-4 grid gap-2">
            <Button
              variant="secondary"
              className="h-14 justify-start gap-3"
              onClick={() => setMode('extra')}
            >
              <CalendarPlus className="h-5 w-5" aria-hidden /> Extra class
            </Button>
            <Button
              variant="secondary"
              className="h-14 justify-start gap-3"
              onClick={() => setMode('holiday')}
            >
              <CalendarOff className="h-5 w-5" aria-hidden /> Holiday
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="batchId">{mode === 'extra' ? 'Batch' : 'Applies to'}</Label>
              <select
                id="batchId"
                name="batchId"
                className={selectClass}
                required={mode === 'extra'}
                defaultValue=""
              >
                {mode === 'holiday' && <option value="">All batches</option>}
                {mode === 'extra' && (
                  <option value="" disabled>
                    Choose a batch
                  </option>
                )}
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="date">Date</Label>
              <Input id="date" name="date" type="date" defaultValue={date} required />
            </div>
            {mode === 'extra' ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="time">Start time</Label>
                  <Input id="time" name="time" type="time" required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="durationMin">Minutes</Label>
                  <Input
                    id="durationMin"
                    name="durationMin"
                    type="number"
                    min={5}
                    max={480}
                    defaultValue={60}
                    required
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="name">Reason</Label>
                <Input id="name" name="name" placeholder="Diwali" required maxLength={120} />
              </div>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setMode('menu')}>
                Back
              </Button>
              <Button type="submit" className="flex-1" disabled={busy}>
                {busy ? 'Saving…' : mode === 'extra' ? 'Add class' : 'Add holiday'}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
