'use client';

import { ArrowLeft, MoreVertical, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import { PickMenu } from '@/components/PickMenu';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { ScheduleEditor } from '@/components/ScheduleEditor';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  formatMoney,
  scheduleText,
  paiseToRupees,
  rupeesToPaise,
  type ScheduleRule,
} from '@/lib/format';
import { EnrollmentRow, type Enrollment } from './EnrollmentRow';
import { EnrollPicker } from './EnrollPicker';
import { BatchClassesTab } from '@/features/teacher/batches/BatchClassesTab';

interface Batch {
  id: string;
  name: string;
  subject: string | null;
  location: string | null;
  startDate: string;
  endDate: string | null;
  monthlyFee: number;
  admissionFee: number | null;
  status: 'active' | 'archived';
  activeStudents: number;
  teacher?: { id: string; name: string | null };
  schedule: ScheduleRule[];
}

interface Warning {
  code: string;
  name: string;
}

export default function BatchDetail() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const { request, user, institute } = useAuth();
  const [batch, setBatch] = useState<Batch | null>(null);
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [otherBatches, setOtherBatches] = useState<Batch[]>([]);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState('');
  const [manage, setManage] = useState<Enrollment | null>(null);
  const [adding, setAdding] = useState(false);
  // The admin can hand the batch to another teacher.
  const [teachers, setTeachers] = useState<{ value: string; label: string }[]>([]);
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const params = useSearchParams();
  const [tab, setTab] = useState(
    ['students', 'classes', 'details'].includes(params.get('tab') ?? '')
      ? params.get('tab')!
      : 'students',
  );

  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      const [b, e, all] = await Promise.all([
        request<{ batch: Batch }>(`/batches/${id}`),
        request<{ enrollments: Enrollment[] }>(`/batches/${id}/enrollments`),
        request<{ batches: Batch[] }>('/batches?status=active'),
      ]);
      setBatch(b.batch);
      setRules(b.batch.schedule);
      setEnrollments(e.enrollments);
      setOtherBatches(all.batches.filter((x) => x.id !== id));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, id]);

  useEffect(() => {
    if (user && user.role !== 'teacher' && user.role !== 'admin')
      router.replace(`/${slug}/teacher`);
    else void load();
  }, [load, user, router, slug]);

  useEffect(() => {
    if (!editing || user?.role !== 'admin') return;
    request<{
      teachers: {
        id: string;
        fullName: string;
        role: string;
        alsoTeaches: boolean;
        status: string;
      }[];
    }>('/teachers')
      .then((r) =>
        setTeachers(
          r.teachers
            .filter((t) => t.status === 'active' && (t.role === 'teacher' || t.alsoTeaches))
            .map((t) => ({ value: t.id, label: t.fullName })),
        ),
      )
      .catch(() => undefined);
    setTeacherId(batch?.teacher?.id ?? null);
  }, [editing, user?.role, request, batch?.teacher?.id]);

  async function run(action: () => Promise<void>, success?: string) {
    setError(null);
    setNotice(null);
    try {
      await action();
      if (success) setNotice(success);
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function saveDetails(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formToObject(e.currentTarget);
    const monthlyFee = rupeesToPaise(v.monthlyFee);
    if (monthlyFee === undefined) return setError('Enter the monthly fee in rupees.');
    await run(async () => {
      await request(`/batches/${id}`, {
        method: 'PATCH',
        body: {
          name: v.name,
          subject: v.subject ?? null,
          location: v.location ?? null,
          startDate: v.startDate,
          endDate: v.endDate ?? null,
          monthlyFee,
          admissionFee: rupeesToPaise(v.admissionFee) ?? null,
          ...(user?.role === 'admin' && teacherId && teacherId !== batch?.teacher?.id
            ? { teacherId }
            : {}),
        },
      });
      setEditing(false);
    }, 'Batch updated. Fee changes apply to future invoices only.');
  }

  async function saveSchedule() {
    await run(async () => {
      const res = await request<{ warnings: Warning[] }>(`/batches/${id}/schedule`, {
        method: 'PUT',
        body: { schedule: rules },
      });
      setWarnings(res.warnings);
    }, 'Schedule saved and upcoming classes updated.');
  }

  async function archive() {
    if (
      !confirm('Archive this batch? Its upcoming classes are removed and no new students can join.')
    )
      return;
    await run(async () => {
      await request(`/batches/${id}/archive`, { method: 'POST', body: {} });
    }, 'Batch archived.');
  }

  if (!batch) {
    return (
      <>
        <FormError message={error} />
        <p role="status">{error ? '' : 'Loading…'}</p>
      </>
    );
  }

  const archived = batch.status === 'archived';
  const pcts = enrollments
    .map((e) => e.attendancePct)
    .filter((x): x is number => typeof x === 'number');
  const avgAtt = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
  const totalDue = enrollments.reduce((n, e) => n + (e.dueAmount ?? 0), 0);
  const needle = search.trim().toLowerCase();
  const shown = needle
    ? enrollments.filter((e) => e.student.fullName.toLowerCase().includes(needle))
    : enrollments;
  const editable = canWrite && !archived;

  return (
    <>
      <header className="mb-4 flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Back to batches" asChild>
          <Link href={`/${slug}/teacher/batches`}>
            <ArrowLeft className="h-5 w-5" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold leading-tight">
            {batch.name}{' '}
            {archived && (
              <span className="text-xs font-normal text-muted-foreground">(archived)</span>
            )}
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            {scheduleText(batch.schedule)} · {formatMoney(batch.monthlyFee)}/mo
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More">
              <MoreVertical className="h-5 w-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {editable && (
              <DropdownMenuItem
                onSelect={() => {
                  setTab('details');
                  setEditing(true);
                }}
              >
                Edit details
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => {
                void navigator.clipboard?.writeText(`${window.location.origin}/${slug}`);
                setNotice('Signup link copied. Students use it to create an account.');
              }}
            >
              Copy signup link
            </DropdownMenuItem>
            {editable && (
              <DropdownMenuItem className="text-destructive" onSelect={() => void archive()}>
                Archive batch
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        {[
          ['students', `${enrollments.length}`, 'Students', ''],
          [
            'register',
            avgAtt === null ? '–' : `${avgAtt}%`,
            'Attendance',
            avgAtt !== null && avgAtt < 50 ? 'text-destructive' : '',
          ],
          [
            'students',
            totalDue > 0 ? formatMoney(totalDue) : '₹0',
            'Fees due',
            totalDue > 0 ? 'text-destructive' : '',
          ],
        ].map(([target, value, label, cls]) => (
          <button
            key={label}
            type="button"
            onClick={() => setTab(target!)}
            className="rounded-xl bg-muted px-2 py-2.5 hover:bg-accent"
          >
            <div className={cn('text-lg font-semibold', cls)}>{value}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
          </button>
        ))}
      </div>
      <FormError message={error} />
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}
      {warnings.map((w) => (
        <p key={w.name} className={styles.banner} role="status">
          This schedule overlaps with “{w.name}”. That is allowed, but check it is intended.
        </p>
      ))}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="students">Students</TabsTrigger>
          <TabsTrigger value="classes">Classes</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>

        <TabsContent value="students">
          <section className="space-y-3" aria-label="Students">
            {enrollments.length === 0 ? (
              <p className={styles.muted}>No students enrolled yet.</p>
            ) : (
              <>
                {enrollments.length >= 8 && (
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search students"
                      className="pl-9"
                      aria-label="Search students"
                    />
                  </div>
                )}
                <ul className="divide-y rounded-2xl border bg-card">
                  {shown.map((e) => {
                    const due = e.dueAmount ?? 0;
                    const chip = e.paymentWaiting
                      ? { t: 'Waiting for you', c: 'bg-warning/15 text-warning' }
                      : due > 0
                        ? { t: `${formatMoney(due)} due`, c: 'bg-destructive/15 text-destructive' }
                        : { t: 'Paid', c: 'bg-success/15 text-success' };
                    return (
                      <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
                          {e.student.fullName
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((p) => p[0])
                            .join('')
                            .toUpperCase()}
                        </span>
                        <Link
                          href={`/${slug}/teacher/students/${e.student.id}`}
                          className="min-w-0 flex-1 text-foreground"
                        >
                          <span className="block truncate text-sm font-medium">
                            {e.student.fullName}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {typeof e.attendancePct === 'number'
                              ? `${e.attendancePct}% attendance`
                              : 'No classes yet'}
                          </span>
                        </Link>
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                            chip.c,
                          )}
                        >
                          {chip.t}
                        </span>
                        {editable && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Manage ${e.student.fullName}`}
                            onClick={() => setManage(e)}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        )}
                      </li>
                    );
                  })}
                  {shown.length === 0 && (
                    <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                      No student matches.
                    </li>
                  )}
                </ul>
              </>
            )}
          </section>
        </TabsContent>

        <TabsContent value="classes">
          <BatchClassesTab
            batchId={id}
            slug={slug}
            canWrite={editable}
            onChanged={() => void load()}
          />
        </TabsContent>

        <TabsContent value="details">
          <div className="space-y-4">
            <dl className="divide-y rounded-2xl border bg-card text-sm">
              {[
                ['Monthly fee', formatMoney(batch.monthlyFee)],
                [
                  'Admission fee',
                  batch.admissionFee != null ? formatMoney(batch.admissionFee) : 'None',
                ],
                ['Schedule', scheduleText(batch.schedule)],
                ['Subject', batch.subject || '–'],
                ['Place', batch.location || '–'],
                ['Runs', `${batch.startDate} to ${batch.endDate ?? 'ongoing'}`],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 px-4 py-3">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {editable && (
              <Button className="w-full" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            )}
            <div className="rounded-2xl border bg-card p-4">
              <div className="font-medium">Signup link</div>
              <p className="mt-1 break-all text-xs text-muted-foreground">
                {typeof window !== 'undefined' ? `${window.location.origin}/${slug}` : `/${slug}`}
              </p>
              <div className="mt-3 flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${window.location.origin}/${slug}`);
                    setNotice('Signup link copied. Students use it to create an account.');
                  }}
                >
                  Copy
                </Button>
                {typeof navigator !== 'undefined' && 'share' in navigator && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void navigator.share({
                        title: batch.name,
                        url: `${window.location.origin}/${slug}`,
                      })
                    }
                  >
                    Share
                  </Button>
                )}
              </div>
            </div>
            {editable && (
              <div className="pt-4 text-center">
                <Button variant="ghost" className="text-destructive" onClick={() => void archive()}>
                  Archive batch
                </Button>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
      <Sheet open={editing} onOpenChange={setEditing}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[90vh] max-w-lg overflow-y-auto rounded-t-2xl"
        >
          <SheetHeader>
            <SheetTitle>Edit batch</SheetTitle>
            <SheetDescription>Fee changes apply to future invoices only.</SheetDescription>
          </SheetHeader>
          <form className={styles.form} onSubmit={saveDetails}>
            <Field label="Batch name" name="name" required defaultValue={batch.name} />
            {user?.role === 'admin' && (
              <div>
                <div className="mb-1 text-sm font-medium">Teacher</div>
                <PickMenu
                  label="Teacher"
                  placeholder="Choose a teacher"
                  options={teachers}
                  value={teacherId}
                  onPick={setTeacherId}
                />
              </div>
            )}
            <Field label="Subject" name="subject" defaultValue={batch.subject ?? ''} />
            <Field label="Location" name="location" defaultValue={batch.location ?? ''} />
            <Field
              label="Starts on"
              name="startDate"
              type="date"
              required
              defaultValue={batch.startDate}
            />
            <Field label="Ends on" name="endDate" type="date" defaultValue={batch.endDate ?? ''} />
            <Field
              label="Monthly fee (₹)"
              name="monthlyFee"
              type="number"
              step="0.01"
              min="0"
              required
              defaultValue={paiseToRupees(batch.monthlyFee)}
            />
            <Field
              label="Admission fee (₹)"
              name="admissionFee"
              type="number"
              step="0.01"
              min="0"
              defaultValue={paiseToRupees(batch.admissionFee)}
            />
            <button className={styles.button}>Save details</button>
          </form>
          <section className={styles.stack} aria-labelledby="schedule-heading">
            <h2 id="schedule-heading">Weekly schedule</h2>
            <ScheduleEditor rules={rules} onChange={setRules} />
            <div>
              <button className={styles.button} onClick={saveSchedule}>
                Save schedule
              </button>
            </div>
          </section>
        </SheetContent>
      </Sheet>
      <Sheet open={manage !== null} onOpenChange={(v) => !v && setManage(null)}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[85vh] max-w-lg overflow-y-auto rounded-t-2xl"
        >
          <SheetHeader>
            <SheetTitle>{manage?.student.fullName}</SheetTitle>
            <SheetDescription>Fee terms, move to another batch, or withdraw.</SheetDescription>
          </SheetHeader>
          {manage && (
            <ul className="mt-3">
              <EnrollmentRow
                enrollment={manage}
                otherBatches={otherBatches}
                canWrite={editable}
                run={async (action, success) => {
                  await run(action, success);
                  setManage(null);
                }}
              />
            </ul>
          )}
        </SheetContent>
      </Sheet>
      {editable && tab === 'students' && (
        <Button
          size="icon"
          aria-label="Add a student to this batch"
          onClick={() => setAdding(true)}
          className="fixed bottom-20 right-4 z-20 h-14 w-14 rounded-full shadow-lg md:bottom-8 md:right-8"
        >
          <Plus className="h-6 w-6" />
        </Button>
      )}
      <Sheet open={adding} onOpenChange={setAdding}>
        <SheetContent
          side="bottom"
          className="mx-auto max-h-[85vh] max-w-lg overflow-y-auto rounded-t-2xl"
        >
          <SheetHeader>
            <SheetTitle>Add a student</SheetTitle>
            <SheetDescription>Pick from students who have signed up on your page.</SheetDescription>
          </SheetHeader>
          <div className="mt-3">
            <EnrollPicker
              batchId={id}
              onEnrolled={(w) => {
                setWarnings(w);
                setAdding(false);
                void load();
              }}
              onError={setError}
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
