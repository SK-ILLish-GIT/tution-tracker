'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { FormError } from '@/components/Field';
import { SwipeRow } from '@/components/SwipeRow';
import styles from '@/components/ui.module.css';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatSession } from '@/lib/format';

interface Session {
  id: string;
  batchId: string;
  batchName: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'held' | 'cancelled';
  cancelReason: string | null;
  checkinOpen: boolean;
  checkinCode: string | null;
  listApproved: boolean;
  canMark: boolean;
  editable: boolean;
}

interface RosterEntry {
  enrollmentId: string;
  studentId: string;
  fullName: string;
  status: 'present' | 'absent' | null;
  awaitingApproval: boolean;
}

interface View {
  session: Session;
  roster: RosterEntry[];
}

const POLL_MS = 3000;

export default function SessionPage() {
  const { slug, id } = useParams<{ slug: string; id: string }>();
  const router = useRouter();
  const { request, user, institute } = useAuth();
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canWrite = institute?.approvalStatus === 'approved' && institute.status === 'active';

  const load = useCallback(async () => {
    try {
      setView(await request<View>(`/sessions/${id}`));
    } catch (err) {
      setError(describeError(err));
    }
  }, [request, id]);

  useEffect(() => {
    if (user && user.role !== 'teacher') router.replace(`/${slug}/teacher`);
    else void load();
  }, [load, user, router, slug]);

  // While check-in is open, keep the list live as students enter the code.
  const open = view?.session.checkinOpen ?? false;
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [open, load]);

  async function act(path: string, method: 'POST' | 'PUT', body: unknown = {}) {
    setBusy(true);
    setError(null);
    try {
      setView(await request<View>(path, { method, body }));
    } catch (err) {
      setError(describeError(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!view) {
    return (
      <>
        <FormError message={error} />
        <p role="status">{error ? '' : 'Loading…'}</p>
      </>
    );
  }

  const { session, roster } = view;
  const count = (s: 'present' | 'absent' | null) => roster.filter((r) => r.status === s).length;
  const awaiting = roster.filter((r) => r.awaitingApproval).length;
  const cancelled = session.status === 'cancelled';
  const markable = canWrite && session.canMark && session.editable && !cancelled;

  const mark = (enrollmentId: string, status: 'present' | 'absent') =>
    act(`/sessions/${id}/attendance`, 'PUT', { marks: [{ enrollmentId, status }] });

  const markAllPresent = () =>
    act(`/sessions/${id}/attendance`, 'PUT', {
      marks: roster.map((r) => ({ enrollmentId: r.enrollmentId, status: 'present' })),
    });

  function approveAll() {
    const checkedIn = roster.length - count(null);
    const rest = count(null);
    if (!confirm(`Approve ${checkedIn} marked students and mark the other ${rest} Absent?`)) return;
    void act(`/sessions/${id}/checkin/approve-all`, 'POST');
  }

  return (
    <>
      <p>
        <Link href={`/${slug}/teacher/batches/${session.batchId}`}>← {session.batchName}</Link>
      </p>
      <h1>{session.batchName}</h1>
      <p className={styles.muted}>
        {formatSession(session.startsAt)}{' '}
        {cancelled ? (
          <span className={styles.badge}>
            Cancelled{session.cancelReason ? `: ${session.cancelReason}` : ''}
          </span>
        ) : session.status === 'held' ? (
          <span className={styles.badge}>Attendance recorded</span>
        ) : null}
      </p>
      <FormError message={error} />

      {cancelled ? (
        <p className={styles.banner}>This class was cancelled, so it has no attendance.</p>
      ) : (
        <>
          {!session.canMark && (
            <p className={styles.banner} role="status">
              This class has not started. You can take attendance from an hour before it begins.
            </p>
          )}
          {session.canMark && !session.editable && (
            <p className={styles.banner} role="status">
              This class is too old to change. Attendance can be edited for a limited number of
              days.
            </p>
          )}

          {markable && (
            <section className={styles.card} aria-labelledby="checkin-heading">
              <h2 id="checkin-heading">Check-in code</h2>
              {session.checkinOpen ? (
                <>
                  <p className={styles.muted}>Students enter this code in their app.</p>
                  <div
                    className={styles.codeBox}
                    aria-label={`Check-in code ${session.checkinCode}`}
                  >
                    {session.checkinCode}
                  </div>
                  <div className={styles.row} style={{ marginTop: '0.75rem' }}>
                    <button
                      className={styles.secondary}
                      disabled={busy}
                      onClick={() => act(`/sessions/${id}/checkin/close`, 'POST')}
                    >
                      Close check-in
                    </button>
                    <button className={styles.button} disabled={busy} onClick={approveAll}>
                      Approve list and mark the rest absent
                    </button>
                  </div>
                </>
              ) : session.listApproved ? (
                <p className={styles.muted}>The check-in list was approved. Change anyone below.</p>
              ) : (
                <div className={styles.row}>
                  <p className={styles.muted}>
                    Show a code so students can check themselves in, or mark everyone by hand below.
                  </p>
                  <span className={styles.row}>
                    <button
                      className={styles.button}
                      disabled={busy}
                      onClick={() => act(`/sessions/${id}/checkin/open`, 'POST')}
                    >
                      Start check-in
                    </button>
                    {awaiting > 0 || count(null) < roster.length ? (
                      <button className={styles.secondary} disabled={busy} onClick={approveAll}>
                        Approve list
                      </button>
                    ) : null}
                  </span>
                </div>
              )}
            </section>
          )}

          <section className={styles.stack} aria-labelledby="roster-heading">
            <div className={styles.row}>
              <h2 id="roster-heading">Students ({roster.length})</h2>
              {markable && roster.length > 0 && (
                <button className={styles.secondary} disabled={busy} onClick={markAllPresent}>
                  Mark all present
                </button>
              )}
            </div>
            <div className={styles.stats} role="status">
              <span>Present {count('present')}</span>
              <span>Absent {count('absent')}</span>
              <span>Not marked {count(null)}</span>
              {awaiting > 0 && <span>Awaiting approval {awaiting}</span>}
            </div>
            {markable && (
              <p className={styles.hint}>
                Swipe a row right for Present, left for Absent, or use P / A.
              </p>
            )}
            {roster.length === 0 ? (
              <p className={styles.muted}>No students are enrolled in this batch.</p>
            ) : (
              <ul className={styles.list} aria-label="Attendance list">
                {roster.map((r) => (
                  <SwipeRow
                    key={r.enrollmentId}
                    name={r.fullName}
                    status={r.status}
                    awaitingApproval={r.awaitingApproval}
                    disabled={!markable || busy}
                    onMark={(s) => mark(r.enrollmentId, s)}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
