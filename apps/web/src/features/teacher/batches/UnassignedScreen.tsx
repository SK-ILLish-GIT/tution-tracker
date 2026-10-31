'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Student {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
}

const selectClass =
  'h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// New signups waiting for a batch: pick one per student and add them.
export function UnassignedScreen() {
  const { slug } = useParams<{ slug: string }>();
  const { request } = useAuth();
  const [students, setStudents] = useState<Student[] | null>(null);
  const [batches, setBatches] = useState<{ id: string; name: string }[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [s, b] = await Promise.all([
        request<{ students: Student[] }>('/students?unassigned=true&pageSize=100'),
        request<{ batches: { id: string; name: string }[] }>('/batches?status=active'),
      ]);
      setStudents(s.students);
      setBatches(b.batches);
    } catch (err) {
      toast.error(describeError(err));
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  async function add(s: Student) {
    const batchId = pick[s.id];
    if (!batchId) return toast.error('Choose a batch first');
    try {
      await request(`/batches/${batchId}/enrollments`, { body: { studentId: s.id } });
      toast.success(`${s.fullName} added`);
      await load();
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  return (
    <div className="space-y-5">
      <Link href={`/${slug}/teacher/batches`} className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Batches
      </Link>
      <h1 className="text-2xl font-semibold">Not in a batch yet</h1>
      {students === null ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : students.length === 0 ? (
        <Card className="p-5 text-sm text-muted-foreground">Everyone is in a batch 🎉</Card>
      ) : (
        <ul className="space-y-3">
          {students.map((s) => (
            <li key={s.id}>
              <Card className="space-y-3 p-4">
                <div>
                  <Link href={`/${slug}/teacher/students/${s.id}`} className="font-medium text-foreground">
                    {s.fullName}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {s.email}
                    {s.phone ? ` · ${s.phone}` : ''}
                  </div>
                </div>
                <div className="flex gap-2">
                  <select
                    aria-label={`Batch for ${s.fullName}`}
                    className={selectClass}
                    value={pick[s.id] ?? ''}
                    onChange={(e) => setPick({ ...pick, [s.id]: e.target.value })}
                  >
                    <option value="" disabled>
                      Choose a batch
                    </option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <Button onClick={() => add(s)}>Add</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
