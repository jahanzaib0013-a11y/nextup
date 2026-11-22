import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';

// Checked on the server, so a logged-out visitor is redirected before the
// page renders instead of seeing it flash while the client-side check runs.
export default async function CreateRoomLayout({ children }: { children: React.ReactNode }) {
  if (!(await getServerSession(authOptions))) redirect('/login');
  return children;
}
