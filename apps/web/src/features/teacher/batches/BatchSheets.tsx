'use client';

import { dateKey } from '@/lib/dates';
import { BookPlus, UserPlus } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PickMenu } from '@/components/PickMenu';
import { ScheduleEditor } from '@/components/ScheduleEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { rupeesToPaise, type ScheduleRule } from '@/lib/format';

type Mode = 'menu' | 'batch' | 'student';

const selectClass =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface Student {
  id: string;
  fullName: string;
  email: string | null;
  phone?: string | null;
}

// The + on the Batches tab: create a batch, or put an existing student into one.
export function BatchSheets({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { request, user, timeZone } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [teachers, setTeachers] = useState<{ value: string; label: string }[]>([]);
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('menu');
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [batches, setBatches] = useState<{ id: string; name: string }[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode('menu');
    setRules([]);
    setQ('');
    request<{ batches: { id: string; name: string }[] }>('/batches?status=active')
      .then((r) => setBatches(r.batches))
      .catch(() => undefined);
    // The admin says who teaches the new batch (themself, if they teach).
    if (isAdmin) {
      request<{
        teachers: {
          id: string;
          fullName: string;
          role: string;
          alsoTeaches: boolean;
          status: string;
        }[];
      }>('/teachers')
        .then((r) => {
          const list = r.teachers.filter(
            (t) => t.status === 'active' && (t.role === 'teacher' || t.alsoTeaches),
          );
          setTeachers(
            list.map((t) => ({
              value: t.id,
              label: t.id === user?.id ? `${t.fullName} (you)` : t.fullName,
            })),
          );
          setTeacherId((cur) => cur ?? list.find((t) => t.id === user?.id)?.id ?? null);
        })
        .catch(() => undefined);
    }
  }, [open, request, isAdmin, user?.id]);

  useEffect(() => {
    if (mode !== 'student') return;
    const t = setTimeout(() => {
      request<{ students: Student[] }>(
        `/students?status=active&pageSize=8${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      )
        .then((r) => setStudents(r.students))
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [mode, q, request]);

  async function createBatch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const monthlyFee = rupeesToPaise(v.monthlyFee);
    if (monthlyFee === undefined) return toast.error('Enter the monthly fee in rupees');
    if (isAdmin && !teacherId) return toast.error('Choose who teaches this batch');
    setBusy(true);
    try {
      const res = await request<{ batch: { id: string } }>('/batches', {
        body: {
          name: v.name,
          subject: v.subject || undefined,
          location: v.location || undefined,
          startDate: v.startDate,
          monthlyFee,
          admissionFee: rupeesToPaise(v.admissionFee),
          schedule: rules,
          ...(isAdmin ? { teacherId } : {}),
        },
      });
      toast.success('Batch created');
      onOpenChange(false);
      router.push(`/${slug}/teacher/batches/${res.batch.id}`);
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function enroll(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (!v.studentId) return toast.error('Choose a student');
    setBusy(true);
    try {
      await request(`/batches/${v.batchId}/enrollments`, { body: { studentId: v.studentId } });
      toast.success('Student added to the batch');
      onOpenChange(false);
      onDone();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[90vh] max-w-lg overflow-y-auto rounded-t-2xl"
      >
        <SheetHeader>
          <SheetTitle>
            {mode === 'menu' ? 'Add' : mode === 'batch' ? 'New batch' : 'Add student to a batch'}
          </SheetTitle>
          <SheetDescription className="sr-only">Choose what to add</SheetDescription>
        </SheetHeader>

        {mode === 'menu' && (
          <div className="mt-4 grid gap-2">
            <Button
              variant="secondary"
              className="h-14 justify-start gap-3"
              onClick={() => setMode('batch')}
            >
              <BookPlus className="h-5 w-5" aria-hidden /> New batch
            </Button>
            <Button
              variant="secondary"
              className="h-14 justify-start gap-3"
              onClick={() => setMode('student')}
            >
              <UserPlus className="h-5 w-5" aria-hidden /> Add student to a batch
            </Button>
          </div>
        )}

        {mode === 'batch' && (
          <form onSubmit={createBatch} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Batch name</Label>
              <Input id="name" name="name" required maxLength={120} placeholder="Class 10 Maths" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="monthlyFee">Monthly fee (₹)</Label>
                <Input
                  id="monthlyFee"
                  name="monthlyFee"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="admissionFee">Admission fee (₹)</Label>
                <Input id="admissionFee" name="admissionFee" type="number" min="0" step="0.01" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="subject">Subject</Label>
                <Input id="subject" name="subject" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="location">Place</Label>
                <Input id="location" name="location" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="startDate">Starts on</Label>
              <Input
                id="startDate"
                name="startDate"
                type="date"
                required
                defaultValue={dateKey(timeZone)}
              />
            </div>
            {isAdmin && (
              <div className="space-y-1.5">
                <Label>Teacher</Label>
                <PickMenu
                  label="Teacher"
                  placeholder={teachers.length ? 'Choose a teacher' : 'Invite a teacher first'}
                  options={teachers}
                  value={teacherId}
                  onPick={setTeacherId}
                />
              </div>
            )}
            <ScheduleEditor rules={rules} onChange={setRules} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setRules([...rules, { weekday: 1, startTime: '17:00', durationMin: 60 }])
              }
            >
              Add a weekly class
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setMode('menu')}>
                Back
              </Button>
              <Button type="submit" className="flex-1" disabled={busy}>
                {busy ? 'Creating…' : 'Create batch'}
              </Button>
            </div>
          </form>
        )}

        {mode === 'student' && (
          <form onSubmit={enroll} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sq">Find a student</Label>
              <Input
                id="sq"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Name, email or phone"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="studentId">Student</Label>
              <select
                id="studentId"
                name="studentId"
                className={selectClass}
                defaultValue=""
                key={students.map((s) => s.id).join()}
              >
                <option value="" disabled>
                  Choose a student
                </option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                    {s.email ? ` · ${s.email}` : s.phone ? ` · ${s.phone}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="batchId">Batch</Label>
              <select id="batchId" name="batchId" className={selectClass} required defaultValue="">
                <option value="" disabled>
                  Choose a batch
                </option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setMode('menu')}>
                Back
              </Button>
              <Button type="submit" className="flex-1" disabled={busy}>
                {busy ? 'Adding…' : 'Add to batch'}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
