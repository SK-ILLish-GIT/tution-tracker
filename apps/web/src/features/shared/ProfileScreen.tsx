'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

interface MyProfile {
  fullName: string;
  email: string;
  phone: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
}

// A student's own details. They belong to the person, so a change applies in every tuition.
function StudentDetails() {
  const { request } = useAuth();
  const [p, setP] = useState<MyProfile | null>(null);
  const [tuitions, setTuitions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    request<{ profile: MyProfile; tuitions: string[] }>('/me/profile')
      .then((r) => {
        setP(r.profile);
        setTuitions(r.tuitions);
      })
      .catch((err) => toast.error(describeError(err)));
  }, [request]);
  if (!p) return null;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    try {
      await request('/me/profile', {
        method: 'PATCH',
        body: {
          fullName: v.fullName,
          phone: v.phone,
          guardianName: v.guardianName?.trim() || null,
          guardianPhone: v.guardianPhone?.trim() || null,
        },
      });
      toast.success(tuitions.length > 1 ? 'Saved in all your tuitions' : 'Saved');
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 rounded-2xl border bg-card p-4">
      <h2 className="font-semibold">Your details</h2>
      <div className="space-y-1.5">
        <Label htmlFor="fn">Name</Label>
        <Input id="fn" name="fullName" defaultValue={p.fullName} required maxLength={120} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ph">Phone</Label>
        <Input
          id="ph"
          name="phone"
          type="tel"
          defaultValue={p.phone ?? ''}
          required
          minLength={5}
          maxLength={20}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="gn">Guardian name</Label>
          <Input id="gn" name="guardianName" defaultValue={p.guardianName ?? ''} maxLength={120} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="gp">Guardian phone</Label>
          <Input
            id="gp"
            name="guardianPhone"
            type="tel"
            defaultValue={p.guardianPhone ?? ''}
            maxLength={20}
          />
        </div>
      </div>
      {tuitions.length > 1 && (
        <p className="text-xs text-muted-foreground">
          These are shared with all your tuitions: {tuitions.join(', ')}.
        </p>
      )}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
    </form>
  );
}

// Who you are: your own name, email and role. Workspace details live in Settings.
export function ProfileScreen() {
  const { user } = useAuth();
  if (!user) return null;
  // A student edits their name below, so it is not listed twice.
  const rows: [string, string][] = [
    ...(user.role === 'student' ? [] : ([['Name', user.fullName]] as [string, string][])),
    ['Email', user.email],
    [
      'Role',
      user.roles && user.roles.length > 1
        ? 'Admin and teacher'
        : user.role === 'admin'
          ? 'Admin'
          : user.role === 'teacher'
            ? 'Teacher'
            : 'Student',
    ],
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Profile</h1>
      <div className="flex items-center gap-4">
        <Avatar className="h-16 w-16">
          <AvatarFallback className="bg-accent text-lg font-semibold text-accent-foreground">
            {initials(user.fullName)}
          </AvatarFallback>
        </Avatar>
        <div className="text-lg font-semibold">{user.fullName}</div>
      </div>
      <dl className="divide-y rounded-2xl border bg-card text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 px-4 py-3">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {user.role === 'student' && <StudentDetails />}
    </div>
  );
}
