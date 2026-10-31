import { WEEKDAYS } from '@/lib/format';

export interface PublicTuition {
  name: string;
  slug: string;
  subject: string | null;
  contactPhone: string | null;
  batches: {
    name: string;
    subject: string | null;
    schedule: { weekday: number; startTime: string }[];
  }[];
}

const clock = (t: string) => {
  const [h = '0', m = '00'] = t.split(':');
  const hh = Number(h);
  return `${hh % 12 || 12}:${m} ${hh < 12 ? 'am' : 'pm'}`;
};

// What anyone may see about a tuition before they are in it. No fees, no students.
export function TuitionPreview({ info }: { info: PublicTuition }) {
  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-xl font-semibold">{info.name}</h2>
        <p className="text-sm text-muted-foreground">
          {[info.subject, info.contactPhone].filter(Boolean).join(' · ') || 'Private tuition'}
        </p>
      </div>
      {info.batches.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Batches</h3>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {info.batches.map((b) => (
              <li key={b.name} className="px-3 py-2.5">
                <div className="font-medium">{b.name}</div>
                <div className="text-xs text-muted-foreground">
                  {[
                    b.subject,
                    b.schedule
                      .map((s) => `${WEEKDAYS[s.weekday]?.slice(0, 3)} ${clock(s.startTime)}`)
                      .join(' · '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
