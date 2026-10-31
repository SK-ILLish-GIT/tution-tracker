import { Suspense } from 'react';
import { ClassesScreen } from '@/features/teacher/classes/ClassesScreen';

export default function Page() {
  return (
    <Suspense>
      <ClassesScreen />
    </Suspense>
  );
}
