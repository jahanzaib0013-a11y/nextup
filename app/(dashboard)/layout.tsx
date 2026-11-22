'use client';

import UpcomingRemindersNotifier from '@/src/components/features/UpcomingRemindersNotifier';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <UpcomingRemindersNotifier />
      {children}
    </>
  );
}
