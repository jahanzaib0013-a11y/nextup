import { redirect } from 'next/navigation';

// The global "Streams Hub" has been retired in favor of room-scoped
// streams/queues. Anything that still links here goes to the dashboard.
export default function StreamsPage() {
  redirect('/dashboard');
}
