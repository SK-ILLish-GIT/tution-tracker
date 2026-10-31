import { MeShell } from '@/features/student/hub/MeShell';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <MeShell>{children}</MeShell>;
}
