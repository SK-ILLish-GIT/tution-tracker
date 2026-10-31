import { Clock, MapPin, Users } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export interface HeroClass {
  id: string;
  batchName: string;
  startsAt: string;
  enrolled: number;
  checkinOpen: boolean;
  /** Set when the class is already under way or has check-ins to approve. */
  awaitingApproval: number;
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

function countdown(iso: string, now: number): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (mins <= 0) return 'happening now';
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  return `in ${h} h ${mins % 60 ? `${mins % 60} min` : ''}`.trim();
}

// The next class that still needs marking, with the one button a teacher wants.
export function HeroCard({ cls, base, now }: { cls: HeroClass; base: string; now: number }) {
  return (
    <section
      aria-label="Next class"
      className="rounded-2xl bg-primary p-5 text-primary-foreground"
    >
      <div className="flex items-center justify-between text-xs font-medium opacity-90">
        <span>{cls.checkinOpen ? 'Check-in is open' : 'Next class'}</span>
        <span>{countdown(cls.startsAt, now)}</span>
      </div>
      <h2 className="mt-1 text-xl font-semibold">{cls.batchName}</h2>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="flex items-center gap-1">
          <Clock className="h-4 w-4" aria-hidden /> {clock(cls.startsAt)}
        </span>
        <span className="flex items-center gap-1">
          <Users className="h-4 w-4" aria-hidden /> {cls.enrolled} students
        </span>
        {cls.awaitingApproval > 0 && (
          <span className="flex items-center gap-1">
            <MapPin className="h-4 w-4" aria-hidden /> {cls.awaitingApproval} checked in
          </span>
        )}
      </p>
      <Button asChild variant="secondary" size="lg" className="mt-4 w-full font-semibold">
        <Link href={`${base}/sessions/${cls.id}`}>Take attendance</Link>
      </Button>
    </section>
  );
}
