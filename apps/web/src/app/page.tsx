import type { Metadata } from 'next';
import { LandingBody } from '@/components/landing/LandingBody';
import { APP_NAME } from '@/lib/config';

export const metadata: Metadata = {
  title: { absolute: `${APP_NAME}: attendance and fees for your tuition` },
  description:
    'Mark attendance in one tap, track monthly fees and send receipts. Made for tuition teachers and institutes, and for the students who join them. Free for your first month.',
};

// The front door, for teachers and for students. The switch at the top picks which one it speaks to.
export default function Home() {
  return <LandingBody />;
}
