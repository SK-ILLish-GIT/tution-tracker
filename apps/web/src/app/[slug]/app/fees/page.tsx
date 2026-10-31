'use client';

import { useAuth } from '@/lib/auth';
import { StudentFees } from './StudentFees';
import { TeacherFees } from './TeacherFees';

export default function FeesPage() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'teacher' ? <TeacherFees /> : <StudentFees />;
}
