'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Field, FormError, formToObject } from '@/components/Field';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScheduleEditor } from '@/components/ScheduleEditor';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  describeSchedule,
  formatMoney,
  paiseToRupees,
  rupeesToPaise,
  type ScheduleRule,
} from '@/lib/format';
import { AttendanceSummary } from './AttendanceSummary';
import { EnrollmentRow, type Enrollment } from './EnrollmentRow';
import { EnrollPicker } from './EnrollPicker';
import { SessionsPanel, type SessionItem } from './SessionsPanel';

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
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') ?? 'students');

  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      const [b, e, s, all] = await Promise.all([
        request<{ batch: Batch }>(`/batches/${id}`),
        request<{ enrollments: Enrollment[] }>(`/batches/${id}/enrollments`),
        request<{ sessions: SessionItem[] }>(`/batches/${id}/sessions`),
        request<{ batches: Batch[] }>('/batches?status=active'),
      ]);
      setBatch(b.batch);
      setRules(b.batch.schedule);
      setEnrollments(e.enrollments);
      setSessions(s.sessions);
      setOtherBatches(all.batches.filter((x) => x.id !== id));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, id]);

  useEffect(() => {
    if (user && user.role !== 'teacher') router.replace(`/${slug}/teacher`);
    else void load();
  }, [load, user, router, slug]);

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
  const editable = canWrite && !archived;

  return (
    <>
      <p>
        <Link href={`/${slug}/teacher/batches`}>← All batches</Link>
      </p>
      <div className={styles.row}>
        <h1>
          {batch.name} {archived && <span className={styles.badge}>Archived</span>}
        </h1>
        {editable && (
          <span className={styles.row}>
            <button className={styles.secondary} onClick={() => setEditing((v) => !v)}>
              {editing ? 'Cancel editing' : 'Edit details'}
            </button>
            <button className={styles.secondary} onClick={archive}>
              Archive
            </button>
          </span>
        )}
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
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="students">Students</TabsTrigger>
          <TabsTrigger value="classes">Classes</TabsTrigger>
          <TabsTrigger value="register">Register</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>

        <TabsContent value="students">
          <section className={styles.stack} aria-labelledby="students-heading">
            <h2 id="students-heading">Students ({enrollments.length})</h2>
            {editable && (
              <EnrollPicker
                batchId={id}
                onEnrolled={(w) => {
                  setWarnings(w);
                  void load();
                }}
                onError={setError}
              />
            )}
            {enrollments.length === 0 ? (
              <p className={styles.muted}>No students enrolled yet.</p>
            ) : (
              <ul className={styles.list}>
                {enrollments.map((e) => (
                  <EnrollmentRow
                    key={e.id}
                    enrollment={e}
                    otherBatches={otherBatches}
                    canWrite={editable}
                    run={run}
                  />
                ))}
              </ul>
            )}
          </section>
        </TabsContent>

        <TabsContent value="classes">
          <SessionsPanel
            slug={slug}
            batchId={id}
            sessions={sessions}
            canWrite={editable}
            onChanged={() => void load()}
          />
        </TabsContent>

        <TabsContent value="register">
          <AttendanceSummary batchId={id} />
        </TabsContent>

        <TabsContent value="details">
      {editing ? (
        <form className={styles.form} onSubmit={saveDetails}>
          <Field label="Batch name" name="name" required defaultValue={batch.name} />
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
      ) : (
        <dl className={styles.card}>
          <p>
            <strong>{formatMoney(batch.monthlyFee)}</strong> per month
            {batch.admissionFee != null && <> · admission {formatMoney(batch.admissionFee)}</>}
          </p>
          <p className={styles.muted}>
            {[batch.subject, batch.location].filter(Boolean).join(' · ') ||
              'No subject or location set'}
          </p>
          <p className={styles.muted}>
            {batch.startDate} to {batch.endDate ?? 'ongoing'}
          </p>
        </dl>
      )}

      <section className={styles.stack} aria-labelledby="schedule-heading">
        <h2 id="schedule-heading">Weekly schedule</h2>
        {editable ? (
          <>
            <ScheduleEditor rules={rules} onChange={setRules} />
            <div>
              <button className={styles.button} onClick={saveSchedule}>
                Save schedule
              </button>
            </div>
          </>
        ) : (
          <p className={styles.muted}>{describeSchedule(batch.schedule)}</p>
        )}
      </section>

        </TabsContent>
      </Tabs>
    </>
  );
}
