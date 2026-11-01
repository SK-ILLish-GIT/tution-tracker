'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Settings {
  name: string;
  subject: string | null;
  contactPhone: string | null;
  invoiceDueDay: number;
  editWindowDays: number;
  lowAttendancePct: number;
  seriousAttendancePct: number;
  joinCode: string;
  joinRequiresApproval: boolean;
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

type FormKey = Exclude<keyof Settings, 'joinCode' | 'joinRequiresApproval'>;

const num = (v: string) => (v.trim() === '' ? NaN : Number(v));

export function SettingsScreen() {
  const { slug } = useParams<{ slug: string }>();
  const { request, institute } = useAuth();
  const [saved, setSaved] = useState<Settings | null>(null);
  const [f, setF] = useState<Record<FormKey, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [approve, setApprove] = useState(true);
  const readOnly = institute?.status === 'suspended';

  const load = (s: Settings) => {
    setSaved(s);
    setCode(s.joinCode);
    setApprove(s.joinRequiresApproval);
    setF({
      name: s.name,
      subject: s.subject ?? '',
      contactPhone: s.contactPhone ?? '',
      invoiceDueDay: String(s.invoiceDueDay),
      editWindowDays: String(s.editWindowDays),
      lowAttendancePct: String(s.lowAttendancePct),
      seriousAttendancePct: String(s.seriousAttendancePct),
    });
  };

  useEffect(() => {
    request<{ settings: Settings }>('/settings')
      .then((r) => load(r.settings))
      .catch((err) => toast.error(describeError(err)));
  }, [request]);

  if (!f || !saved) return <Skeleton className="h-96 w-full rounded-xl" />;

  const set = (k: FormKey) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.value });

  const low = num(f.lowAttendancePct);
  const serious = num(f.seriousAttendancePct);
  const due = num(f.invoiceDueDay);
  const win = num(f.editWindowDays);
  const problems: string[] = [];
  if (f.name.trim().length < 2) problems.push('Enter a workspace name');
  if (!(low >= 0 && low <= 100) || !(serious >= 0 && serious <= 100))
    problems.push('Attendance levels must be between 0 and 100');
  else if (serious > low) problems.push('The serious level can’t be higher than the warning level');
  if (!Number.isInteger(due) || due < 1 || due > 28) problems.push('Due day must be 1 to 28');
  if (!Number.isInteger(win) || win < 0 || win > 60)
    problems.push('Edit window must be 0 to 60 days');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f || problems.length > 0) return;
    setBusy(true);
    try {
      const res = await request<{ settings: Settings }>('/settings', {
        method: 'PATCH',
        body: {
          name: f.name.trim(),
          subject: f.subject.trim() || null,
          contactPhone: f.contactPhone.trim() || null,
          invoiceDueDay: due,
          editWindowDays: win,
          lowAttendancePct: low,
          seriousAttendancePct: serious,
          joinRequiresApproval: approve,
        },
      });
      load(res.settings);
      toast.success('Settings saved');
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-6" aria-label="Settings">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Tuition code</h2>
        <p className="text-sm text-muted-foreground">
          Students use this code, or your link, to ask to join. Share it only with students you
          want.
        </p>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-muted px-4 py-3">
          <span
            className="font-mono text-2xl font-semibold tracking-[0.25em]"
            aria-label={`Tuition code ${code.split('').join(' ')}`}
          >
            {code}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(code);
              toast.success('Code copied');
            }}
          >
            Copy
          </Button>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={readOnly}
          onClick={async () => {
            if (
              !confirm(
                'Make a new code? The old code will stop working. Students already in are not affected.',
              )
            )
              return;
            try {
              const r = await request<{ joinCode: string }>('/settings/join-code/reset', {
                body: {},
              });
              setCode(r.joinCode);
              toast.success('New code made. The old one no longer works');
            } catch (err) {
              toast.error(describeError(err));
            }
          }}
        >
          Make a new code
        </Button>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4"
            checked={approve}
            onChange={(e) => setApprove(e.target.checked)}
          />
          <span>
            <span className="font-medium">I approve each new student</span>
            <span className="block text-xs text-muted-foreground">
              When off, students who use your code or link are in at once.
            </span>
          </span>
        </label>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Attendance alerts</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="low"
            label="Warning below (%)"
            hint="Students under this show in Low attendance reports."
          >
            <Input
              id="low"
              inputMode="numeric"
              value={f.lowAttendancePct}
              onChange={set('lowAttendancePct')}
            />
          </Field>
          <Field
            id="serious"
            label="Serious below (%)"
            hint="Students under this are counted on your Home screen."
          >
            <Input
              id="serious"
              inputMode="numeric"
              value={f.seriousAttendancePct}
              onChange={set('seriousAttendancePct')}
            />
          </Field>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Fees</h2>
        <Field
          id="due"
          label="Fee due day of the month"
          hint="From the next invoice onward. Invoices already issued keep their date."
        >
          <Input
            id="due"
            inputMode="numeric"
            value={f.invoiceDueDay}
            onChange={set('invoiceDueDay')}
            className="max-w-32"
          />
        </Field>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Classes</h2>
        <Field
          id="window"
          label="Days you can change attendance after a class"
          hint="After this, marks are locked."
        >
          <Input
            id="window"
            inputMode="numeric"
            value={f.editWindowDays}
            onChange={set('editWindowDays')}
            className="max-w-32"
          />
        </Field>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Workspace</h2>
        <Field id="name" label="Workspace name">
          <Input id="name" value={f.name} onChange={set('name')} maxLength={120} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="subject" label="Subject">
            <Input id="subject" value={f.subject} onChange={set('subject')} maxLength={120} />
          </Field>
          <Field id="phone" label="Contact phone">
            <Input
              id="phone"
              inputMode="tel"
              value={f.contactPhone}
              onChange={set('contactPhone')}
              maxLength={20}
            />
          </Field>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="font-semibold">Plan and billing</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Your plan, this month’s student count, and what you owe the platform.
        </p>
        <Link
          href={`/${slug}/teacher/settings/billing`}
          className="mt-2 inline-block text-sm font-medium text-primary"
        >
          Open plan and billing
        </Link>
      </Card>

      {problems.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          {problems[0]}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        disabled={busy || problems.length > 0 || readOnly}
        className="w-full sm:w-auto"
      >
        {busy ? 'Saving…' : 'Save changes'}
      </Button>
      {readOnly && (
        <p className="text-sm text-muted-foreground">This workspace is read-only right now.</p>
      )}
    </form>
  );
}
