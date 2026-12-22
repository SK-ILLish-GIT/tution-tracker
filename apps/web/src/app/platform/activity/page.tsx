'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { describeActivity, when, type ActivityRow } from '@/components/platform/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { usePlatformRequest } from '@/lib/platform';

type Row = ActivityRow & { instituteId: string; instituteName: string };
const PAGE_SIZE = 30;

// What the platform's people did, newest first.
export default function ActivityPage() {
  const request = usePlatformRequest();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ activity: Row[]; total: number } | null>(null);

  useEffect(() => {
    request<{ activity: Row[]; total: number }>(
      `/platform/activity?page=${page}&pageSize=${PAGE_SIZE}`,
    )
      .then(setData)
      .catch((err) => toast.error(describeError(err)));
  }, [request, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Activity</h1>
      {data === null ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : data.activity.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
      ) : (
        <Card className="divide-y">
          {data.activity.map((a) => (
            <div key={a.id} className="p-4 text-sm">
              <Link
                href={`/platform/tuitions/${a.instituteId}`}
                className="font-medium hover:underline"
              >
                {a.instituteName}
              </Link>
              <div>{describeActivity(a)}</div>
              <div className="text-xs text-muted-foreground">
                {when(a.createdAt)}
                {a.by ? ` · ${a.by}` : ''}
              </div>
            </div>
          ))}
        </Card>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
