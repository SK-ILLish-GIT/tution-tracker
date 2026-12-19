import { clock } from '@/lib/dates';
import { useAuth } from '@/lib/auth';
import { Clock, Users } from 'lucide-react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface HeroClass {
  id: string;
  batchName: string;
  startsAt: string;
  endsAt: string;
  enrolled: number;
  checkinOpen: boolean;
  /** Set when the class is already under way or has check-ins to approve. */
  awaitingApproval: number;
}


function countdown(iso: string, now: number): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (mins <= 0) return 'happening now';
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  return `in ${h} h ${mins % 60 ? `${mins % 60} min` : ''}`.trim();
}

// The next class that still needs marking, with the one button a teacher wants. A class that has
// started (or has check-in open) gets a "Live" look and shows how many students have checked in.
export function HeroCard({ cls, base, now }: { cls: HeroClass; base: string; now: number }) {
  // A class that has already finished and was never marked is not "live": it needs catching up.
  const { timeZone } = useAuth();
  const ended = new Date(cls.endsAt).getTime() <= now && !cls.checkinOpen;
  const live = !ended && (new Date(cls.startsAt).getTime() <= now || cls.checkinOpen);
  return (
    <Link
      href={`${base}/classes/${cls.id}`}
      aria-label={`${ended ? 'Class not marked yet' : live ? 'Class in progress' : 'Next class'}: ${cls.batchName}. Open class`}
      className={cn(
        'flex h-full flex-col justify-between rounded-2xl p-5 text-primary-foreground outline-offset-2 transition-transform active:scale-[0.99]',
        live ? 'bg-success ring-4 ring-success/25' : 'bg-primary',
      )}
    >
      <div className="flex items-center justify-between text-xs font-medium">
        {live ? (
          <span className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
            </span>
            Live now
          </span>
        ) : (
          <span className="opacity-90">{ended ? 'Class ended' : 'Next class'}</span>
        )}
        <span className="opacity-90">
          {ended
            ? 'Not marked yet'
            : live
              ? cls.checkinOpen
                ? 'Check-in open'
                : 'In progress'
              : countdown(cls.startsAt, now)}
        </span>
      </div>
      <h2 className="mt-1 text-xl font-semibold">{cls.batchName}</h2>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="flex items-center gap-1">
          <Clock className="h-4 w-4" aria-hidden /> {clock(cls.startsAt, timeZone)}
        </span>
        <span className="flex items-center gap-1">
          <Users className="h-4 w-4" aria-hidden />
          {live && cls.checkinOpen
            ? `${cls.awaitingApproval} of ${cls.enrolled} checked in`
            : `${cls.enrolled} students`}
        </span>
      </p>
      {live && cls.checkinOpen && cls.enrolled > 0 && (
        <div className="mt-3 h-1.5 rounded-full bg-white/30" aria-hidden>
          <div
            className="h-1.5 rounded-full bg-white"
            style={{
              width: `${Math.min(100, Math.round((cls.awaitingApproval / cls.enrolled) * 100))}%`,
            }}
          />
        </div>
      )}
      <span
        className={cn(
          buttonVariants({ variant: 'secondary', size: 'lg' }),
          'mt-4 w-full font-semibold',
        )}
      >
        {cls.checkinOpen && cls.awaitingApproval > 0
          ? `Review ${cls.awaitingApproval} check-in${cls.awaitingApproval > 1 ? 's' : ''}`
          : 'Take attendance'}
      </span>
    </Link>
  );
}
