'use client';

import { useAuth } from '@/lib/auth';
import { TeacherHome } from './TeacherHome';

export default function Page() {
  const { user } = useAuth();
  return user ? <TeacherHome name={user.fullName} /> : null;
}
