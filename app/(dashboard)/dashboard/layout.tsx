import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';

// Same server-side check as /rooms/create: no flash of the page when logged out.
export default async function DashboardPageLayout({ children }: { children: React.ReactNode }) {
  if (!(await getServerSession(authOptions))) redirect('/');
  return children;
}
