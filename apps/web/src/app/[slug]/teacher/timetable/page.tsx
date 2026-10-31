import { Suspense } from 'react';
import { TimetableScreen } from '@/features/teacher/timetable/TimetableScreen';

export default function Page() {
  return (
    <Suspense>
      <TimetableScreen />
    </Suspense>
  );
}
