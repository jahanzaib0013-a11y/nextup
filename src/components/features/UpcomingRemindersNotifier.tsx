'use client';

import { useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { useToast } from '@/src/components/ui';

type UpcomingEvent = {
  id: string;
  title: string;
  scheduledAt: string;
  room?: { id: string; name: string };
};

const THRESHOLDS = [
  { key: '10m', ms: 10 * 60 * 1000, label: 'in 10 minutes' },
  { key: '5m', ms: 5 * 60 * 1000, label: 'in 5 minutes' },
  { key: '1m', ms: 60 * 1000, label: 'in 1 minute' },
  { key: 'now', ms: 0, label: 'starting now' },
];

export default function UpcomingRemindersNotifier() {
  const { status } = useSession();
  const { addToast } = useToast();
  const notifiedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (status !== 'authenticated') return;
    try {
      const raw = sessionStorage.getItem('notified-event-thresholds');
      if (raw) notifiedRef.current = new Set(JSON.parse(raw));
    } catch {}
  }, [status]);

  useEffect(() => {
    if (status !== 'authenticated') return;

    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/user/upcoming', { credentials: 'include' });
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => ({}));
        const events: UpcomingEvent[] = (data?.data?.events || data?.events || []) as UpcomingEvent[];
        const now = Date.now();
        for (const ev of events) {
          const t = new Date(ev.scheduledAt).getTime();
          if (Number.isNaN(t)) continue;
          const diff = t - now;
          for (const th of THRESHOLDS) {
            if (diff <= th.ms && diff > th.ms - 60 * 1000) {
              const k = `${ev.id}:${th.key}`;
              if (notifiedRef.current.has(k)) continue;
              notifiedRef.current.add(k);
              try { sessionStorage.setItem('notified-event-thresholds', JSON.stringify([...notifiedRef.current])); } catch {}
              const roomName = ev.room?.name ? ` in ${ev.room.name}` : '';
              addToast(`Reminder: "${ev.title}"${roomName} is ${th.label}.`, th.key === 'now' ? 'success' : 'info', 7000);
            }
          }
        }
      } catch {
        // best-effort
      }
    };

    void check();
    const interval = setInterval(() => { void check(); }, 60 * 1000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [status, addToast]);

  return null;
}
