'use client';

import { Check, ChevronDown, Layers, Plus } from 'lucide-react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { APP_NAME } from '@/lib/config';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Tuition {
  slug: string;
  name: string;
  current: boolean;
  status: string;
  dueAmount: number;
  overdue: boolean;
}

// For students: the tuition name in the top bar is a menu to switch tuition, see them all together,
// or join another one.
export function TuitionSwitcher() {
  const { slug } = useParams<{ slug: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const { request, institute, switchTuition } = useAuth();
  const [list, setList] = useState<Tuition[]>([]);
  const onAll = pathname === `/${slug}/student/all`;

  const load = useCallback(async () => {
    try {
      setList((await request<{ tuitions: Tuition[] }>('/me/tuitions')).tuitions);
    } catch {
      // The menu still shows the current tuition from the session.
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load, slug]);

  async function go(to: string) {
    if (to === slug) return router.push(onAll ? `/${slug}/student` : pathname);
    try {
      await switchTuition(to);
      const sub = pathname.replace(`/${slug}/student`, '');
      const keep = ['/attendance', '/fees', '/notices'].includes(sub) ? sub : '';
      router.push(`/${to}/student${keep}`);
    } catch (err) {
      toast.error(describeError(err));
    }
  }

  const multi = list.length > 1;
  return (
    <>
      <DropdownMenu onOpenChange={(o) => o && void load()}>
        <DropdownMenuTrigger asChild>
          <button type="button" className="min-w-0 text-left" aria-label="Switch tuition">
            <div className="font-display text-xl font-semibold leading-tight md:hidden">
              {APP_NAME}
            </div>
            <div className="flex items-center gap-1 text-xs text-muted-foreground md:font-display md:text-xl md:font-semibold md:text-foreground">
              <span className="truncate">{onAll ? 'All my tuitions' : institute?.name}</span>
              <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
            </div>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            Your tuitions
          </DropdownMenuLabel>
          {list.map((t) => (
            <DropdownMenuItem
              key={t.slug}
              onSelect={() => void go(t.slug)}
              className="justify-between gap-2 py-2.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                {t.current && !onAll ? (
                  <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                ) : (
                  <span className="w-4" />
                )}
                <span className="truncate">{t.name}</span>
              </span>
              {t.dueAmount > 0 && (
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
                    t.overdue
                      ? 'bg-destructive/15 text-destructive'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  {formatMoney(t.dueAmount)} due
                </span>
              )}
            </DropdownMenuItem>
          ))}
          {multi && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => router.push(`/${slug}/student/all`)}
                className="py-2.5"
              >
                <Layers className="mr-2 h-4 w-4" aria-hidden /> All my tuitions
                {onAll && <Check className="ml-auto h-4 w-4 text-primary" aria-hidden />}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => router.push('/me?add=1')}
            className="py-2.5 text-primary"
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden /> Add another tuition
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
