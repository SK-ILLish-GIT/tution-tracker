'use client';

import { SettingsScreen } from '@/features/teacher/settings/SettingsScreen';
import { useAuth } from '@/lib/auth';

// Tuition settings belong to the admin. A teacher is told so instead of seeing the form.
export default function Page() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role !== 'admin') {
    return (
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Tuition settings are for the admin.
          {user.roles?.includes('admin') &&
            ' Switch to the Admin view from your profile menu to open them.'}
        </p>
      </div>
    );
  }
  return <SettingsScreen />;
}
