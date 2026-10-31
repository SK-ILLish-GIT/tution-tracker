'use client';

import { useAuth } from '@/lib/auth';
import { StudentHome } from './StudentHome';
import { TeacherHome } from './TeacherHome';

export default function Home() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'teacher' ? (
    <TeacherHome name={user.fullName} />
  ) : (
    <StudentHome name={user.fullName} />
  );
}
