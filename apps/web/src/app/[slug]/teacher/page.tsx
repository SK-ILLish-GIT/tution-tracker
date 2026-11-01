'use client';

import { useAuth } from '@/lib/auth';
import { AdminHome } from '@/features/teacher/home/AdminHome';
import { TeacherHome } from '@/features/teacher/home/TeacherHome';

export default function Page() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'admin' ? (
    <AdminHome name={user.fullName} />
  ) : (
    <TeacherHome name={user.fullName} />
  );
}
