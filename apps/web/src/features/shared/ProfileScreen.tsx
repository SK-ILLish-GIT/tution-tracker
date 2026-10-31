'use client';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { useAuth } from '@/lib/auth';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

// Who you are: your own name, email and role. Workspace details live in Settings.
export function ProfileScreen() {
  const { user } = useAuth();
  if (!user) return null;
  const rows: [string, string][] = [
    ['Name', user.fullName],
    ['Email', user.email],
    ['Role', user.role === 'teacher' ? 'Teacher' : 'Student'],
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
    </div>
  );
}
