'use client';

import { useAuth } from '@/lib/auth';
import { StudentHome } from '@/features/student/home/StudentHome';

export default function Page() {
  const { user } = useAuth();
  return user ? <StudentHome name={user.fullName} /> : null;
}
