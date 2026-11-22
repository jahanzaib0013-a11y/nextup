'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Appbar, useToast, DashboardNav } from '@/src/components';
import { Plus, ExternalLink, Video, Globe, Lock, Users, Loader2, Calendar, Bell, LayoutGrid, Play, X, Clock } from 'lucide-react';
import { getApiErrorMessage } from '@/src/lib/utils';
import { motion } from 'framer-motion';

export default function DashboardPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const { addToast } = useToast();

  const [rooms, setRooms] = useState<Array<{
    id: string;
    name: string;
    description: string | null;
    isPublic: boolean;
    isPaid?: boolean;
    priceAmount?: number | null;
    currency?: string | null;
    currentStream: {
      customThumbnail?: string | null;
      stream: {
    id: string;
    title: string;
    extractedId: string;
        bigImg: string;
        smallImg: string;
      };
    } | null;
    _count: {
      members: number;
      streams: number;
    };
    createdAt: string;
  }>>([]);
  const [loading, setLoading] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [upcomingEvents, setUpcomingEvents] = useState<Array<{
    id: string;
    title: string;
    description?: string | null;
    scheduledAt: string;
    videoTitle?: string | null;
    videoUrl?: string | null;
    videoThumbnail?: string | null;
    videoExtractedId?: string | null;
    room: { id: string; name: string };
    createdBy?: { id: string; email?: string };
  }>>([]);
  const [loadingUpcoming, setLoadingUpcoming] = useState(false);
  const [selectedReminder, setSelectedReminder] = useState<(typeof upcomingEvents)[number] | null>(null);
  const [reminderNow, setReminderNow] = useState(Date.now());

  useEffect(() => {
    if (!selectedReminder) return;
    setReminderNow(Date.now());
    const t = setInterval(() => setReminderNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [selectedReminder]);

  // Check if user is logged in
  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/');
    }
  }, [status, router]);

  // Get user ID when session is available
  useEffect(() => {
    if (session?.user?.email && status === 'authenticated') {
      fetchUserId();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, status]);

  // Fetch rooms when we have user ID (or on mount for global feed)
  useEffect(() => {
    fetchRooms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (status === 'authenticated') {
      fetchUpcomingEvents();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const fetchUserId = async () => {
    try {
      const response = await fetch('/api/user', {
        credentials: 'include',
      });

      if (response.ok) {
        const user = await response.json();
        setUserId(user.id);
      } else {
        addToast('Failed to load user information', 'error');
      }
    } catch (error) {
      console.error('Error fetching user ID:', error);
      addToast('Failed to load user information', 'error');
    }
  };

  const fetchRooms = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/rooms?myRooms=true', {
        credentials: 'include',
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, data, 'Failed to load rooms'));
      }

      const result = data.data || data;
      setRooms(result.rooms || []);
    } catch (error) {
      console.error('Error fetching rooms:', error);
      addToast(error instanceof Error ? error.message : 'Failed to load rooms. Please try again.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchUpcomingEvents = async () => {
    try {
      setLoadingUpcoming(true);
      const response = await fetch('/api/user/upcoming', { credentials: 'include' });
      if (!response.ok) return;
      const data = await response.json();
      const result = data.data || data;
      setUpcomingEvents(result.events || []);
    } catch (error) {
      console.error('Error fetching upcoming events:', error);
    } finally {
      setLoadingUpcoming(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="text-brand animate-spin" size={48} />
      </div>
    );
  }

  if (!session) {
    return null;
  }

  const formatEventTime = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Appbar />

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="mb-4 flex justify-end">
          <DashboardNav />
        </div>

        <motion.section
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6"
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <LayoutGrid size={18} />
                </div>
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 leading-none">My Rooms</h1>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100">
                      <Bell size={14} /> {upcomingEvents.length}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100">
                      <Video size={14} /> {rooms.length}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:justify-end">
                <button
                  onClick={() => window.dispatchEvent(new CustomEvent('open-join-room'))}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 transition-colors"
                  title="Join room"
                  aria-label="Join room"
                >
                  <Users size={16} />
                  <span className="hidden sm:inline">Join</span>
                </button>
                <button
                  onClick={() => router.push('/rooms/create')}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-brand text-brand-ink font-semibold hover:bg-brand-dark transition-colors"
                  title="Create room"
                  aria-label="Create room"
                >
                  <Plus size={16} />
                  <span className="hidden sm:inline">Create</span>
                </button>
              </div>
            </div>
          </div>
        </motion.section>

        <div className="grid grid-cols-1 xl:grid-cols-[1.3fr_0.7fr] gap-5 lg:gap-6 items-start">
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.03 }}
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 inline-flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 text-slate-700">
                  <LayoutGrid size={16} />
                </span>
                My Rooms
              </h2>
              <span className="text-xs text-slate-500">{rooms.length}</span>
            </div>

            {loading ? (
              <div className="rounded-xl border border-slate-200 p-8 flex items-center justify-center bg-slate-50/60">
                <Loader2 className="text-brand animate-spin" size={24} />
              </div>
            ) : rooms.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center bg-slate-50/50">
                <Video className="mx-auto mb-2 text-slate-400" size={22} />
                <p className="text-sm text-slate-600">No rooms yet</p>
              </div>
            ) : (
              <div className="space-y-3">
                {rooms.map((room, index) => (
                  <motion.div
                    key={room.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.03 }}
                    onClick={() => router.push(`/rooms/${room.id}`)}
                    className="border border-slate-200 rounded-xl overflow-hidden hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer group bg-white"
                  >
                    <div className="flex items-stretch">
                      <div className="relative w-24 sm:w-28 shrink-0 bg-slate-100 min-h-[5.5rem]">
                        {room.currentStream?.stream ? (
                          <Image
                            src={room.currentStream.customThumbnail || room.currentStream.stream.bigImg || room.currentStream.stream.smallImg || `https://i.ytimg.com/vi/${room.currentStream.stream.extractedId}/hqdefault.jpg`}
                            alt={room.name}
                            fill
                            className="object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Video className="text-slate-400" size={22} />
                          </div>
                        )}
                        <div className="absolute top-1.5 left-1.5 flex items-center gap-1.5">
                          {room.isPublic ? (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/90 text-slate-700 border border-white/70" title="Public"><Globe size={12} /></span>
                          ) : (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-900/75 text-white" title="Private"><Lock size={12} /></span>
                          )}
                          {room.isPaid && (
                            <span className="inline-flex items-center px-2 h-6 rounded-full bg-amber-400/95 text-amber-950 text-[11px] font-bold" title="Paid room">
                              {room.currency || 'PKR'} {room.priceAmount ?? 0}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-3 sm:p-3.5 flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <h3 className="text-slate-900 font-semibold leading-snug line-clamp-1 group-hover:text-brand-strong transition-colors">
                            {room.name}
                          </h3>
                          <ExternalLink size={14} className="text-slate-400 shrink-0 mt-0.5" />
                        </div>
                        <div className="flex items-center gap-3 text-sm text-slate-600">
                          <span className="inline-flex items-center gap-1.5" title="Members"><Users size={14} /> {room._count.members}</span>
                          <span className="inline-flex items-center gap-1.5" title="Streams"><Video size={14} /> {room._count.streams}</span>
                          {room.currentStream && <span className="inline-flex items-center gap-1.5 text-emerald-700" title="Live"><Play size={14} /></span>}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 inline-flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-amber-100 text-amber-700">
                  <Bell size={16} />
                </span>
                Reminders
              </h2>
              <span className="text-xs text-slate-500 inline-flex items-center gap-1"><Calendar size={13} /> Upcoming</span>
            </div>

            {loadingUpcoming ? (
              <div className="rounded-xl border border-slate-200 p-8 flex items-center justify-center bg-slate-50/60">
                <Loader2 className="text-brand animate-spin" size={24} />
              </div>
            ) : upcomingEvents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center bg-slate-50/50">
                <Calendar className="mx-auto mb-2 text-slate-400" size={22} />
                <p className="text-sm text-slate-600">No reminders</p>
              </div>
            ) : (
              <div className="space-y-3">
                {upcomingEvents.map((ev) => {
                  const when = new Date(ev.scheduledAt);
                  const startsSoon = when.getTime() - Date.now() <= 60 * 60 * 1000 && when.getTime() >= Date.now();
                  return (
                    <button
                      key={ev.id}
                      onClick={() => setSelectedReminder(ev)}
                      className={`w-full text-left rounded-xl border p-3.5 sm:p-4 transition-all hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                        startsSoon ? 'border-amber-300 bg-amber-50/70' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {(ev.videoThumbnail || ev.videoExtractedId) && (
                          <div className="relative w-24 sm:w-28 aspect-video rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                            <Image
                              src={ev.videoThumbnail || (ev.videoExtractedId ? `https://i.ytimg.com/vi/${ev.videoExtractedId}/mqdefault.jpg` : '/placeholder.png')}
                              alt={ev.videoTitle || ev.title}
                              fill
                              sizes="112px"
                              className="object-cover"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/10">
                              <div className="w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center">
                                <Play size={12} className="ml-0.5" />
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3 mb-2">
                            <h3 className="font-semibold text-slate-900 leading-snug line-clamp-2">{ev.title}</h3>
                            {startsSoon && (
                              <span className="shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700" title="Starting soon" aria-label="Starting soon">
                                <Bell size={13} />
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-slate-600">
                            <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full"><Users size={14} className="shrink-0" /><span className="truncate">{ev.room.name}</span></span>
                            <span className="inline-flex items-center gap-1.5"><Calendar size={14} className="shrink-0" />{formatEventTime(ev.scheduledAt)}</span>
                            {ev.videoTitle && <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full"><Video size={14} className="shrink-0" /><span className="truncate">{ev.videoTitle}</span></span>}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </motion.section>
        </div>
      </div>

      {selectedReminder && (() => {
        const ev = selectedReminder;
        const target = new Date(ev.scheduledAt).getTime();
        const diff = Math.max(0, target - reminderNow);
        const totalSeconds = Math.floor(diff / 1000);
        const days = Math.floor(totalSeconds / 86400);
        const hours = Math.floor((totalSeconds % 86400) / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        const started = diff <= 0;
        const thumb = ev.videoThumbnail || (ev.videoExtractedId ? `https://i.ytimg.com/vi/${ev.videoExtractedId}/hqdefault.jpg` : null);
        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setSelectedReminder(null)}
          >
            <div
              className="w-full max-w-3xl bg-slate-950 text-white rounded-2xl overflow-hidden border border-white/10 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="relative w-full aspect-video bg-slate-900">
                {thumb ? (
                  <Image src={thumb} alt={ev.videoTitle || ev.title} fill sizes="(max-width: 768px) 100vw, 768px" className="object-cover scale-105 blur-[3px] brightness-[0.55]" />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center text-slate-400 bg-slate-900">
                    <Video size={48} />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/25" />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/15 to-slate-950/30" />
                <div className="absolute top-4 left-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/45 border border-white/15 text-xs font-medium">
                  <Clock size={14} />
                  {started ? 'Starting now' : 'Premieres in'}
                </div>
                <button
                  onClick={() => setSelectedReminder(null)}
                  className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/45 hover:bg-black/60 border border-white/15 flex items-center justify-center"
                  aria-label="Close reminder preview"
                >
                  <X size={16} />
                </button>
                <div className="absolute inset-0 flex items-center justify-center">
                  <button
                    onClick={() => router.push(`/rooms/${ev.room.id}?event=${encodeURIComponent(ev.id)}`)}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/15 hover:bg-white/20 backdrop-blur-md border border-white/25 text-white font-semibold shadow-lg transition-colors"
                  >
                    <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-brand text-brand-ink">
                      <Play size={14} className="ml-0.5" />
                    </span>
                    {started ? 'Join Premiere' : 'Premiere'}
                  </button>
                </div>
                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
                  <p className="text-xs sm:text-sm text-white/75 mb-2">{ev.room.name}</p>
                  <h3 className="text-xl sm:text-3xl font-bold leading-tight mb-3">{ev.title}</h3>
                  {ev.videoTitle && <p className="text-sm text-white/80 line-clamp-1 mb-4">{ev.videoTitle}</p>}
                  <div className="flex flex-wrap items-end gap-3 sm:gap-4">
                    {started ? (
                      <div className="px-4 py-3 rounded-xl bg-brand text-brand-ink font-semibold">Event is starting</div>
                    ) : (
                      [
                        { label: 'Days', value: days },
                        { label: 'Hours', value: hours },
                        { label: 'Min', value: minutes },
                        { label: 'Sec', value: seconds },
                      ].map((item) => (
                        <div key={item.label} className="min-w-[72px] sm:min-w-[84px] px-3 py-2 rounded-xl bg-black/35 border border-white/10 text-center">
                          <div className="text-2xl sm:text-3xl font-bold tabular-nums">{String(item.value).padStart(2, '0')}</div>
                          <div className="text-[11px] uppercase tracking-wider text-white/70">{item.label}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-950">
                <div className="text-sm text-slate-300">
                  <div className="inline-flex items-center gap-2"><Calendar size={14} /> {formatEventTime(ev.scheduledAt)}</div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setSelectedReminder(null)}
                    className="px-4 py-2 rounded-full border border-white/15 text-white/90 hover:bg-white/5 transition-colors"
                  >
                    Close
                  </button>
                  <button
                    onClick={() => router.push(`/rooms/${ev.room.id}?event=${encodeURIComponent(ev.id)}`)}
                    className="px-4 py-2 rounded-full bg-brand text-brand-ink font-semibold hover:bg-brand-dark transition-colors"
                  >
                    Go to room
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
