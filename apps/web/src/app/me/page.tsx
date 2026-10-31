import { Suspense } from 'react';
import { HubScreen } from '@/features/student/hub/HubScreen';

export default function Page() {
  return (
    <Suspense>
      <HubScreen />
    </Suspense>
  );
}
