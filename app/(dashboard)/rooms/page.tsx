'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Appbar } from '@/src/components';
import { Plus, Users, Loader2, Search } from 'lucide-react';
import { getApiErrorMessage } from '@/src/lib/utils';
import { motion } from 'framer-motion';
import EmptyState from '@/src/components/ui/EmptyState';
import JoinRoomModal from '@/src/components/features/JoinRoomModal';
import { DashboardNav } from '@/src/components';

interface Room {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  isPaid?: boolean;
  priceAmount?: number | null;
  currency?: string | null;
  creator: {
    id: string;
  };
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
}

export default function RoomsPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [liveNowOnly, setLiveNowOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showJoinModal, setShowJoinModal] = useState(false);

  // Listen for join room event from FAB
  useEffect(() => {
    const handleOpenJoin = () => setShowJoinModal(true);
    window.addEventListener('open-join-room', handleOpenJoin);
    return () => window.removeEventListener('open-join-room', handleOpenJoin);
  }, []);

  useEffect(() => {
    fetchRooms();
  }, []);

  const fetchRooms = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await fetch('/api/rooms', {
        credentials: 'include',
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, data, 'Failed to load rooms'));
      }

      setRooms(data.rooms || []);
    } catch (error) {
      console.error('Error fetching rooms:', error);
      setError(error instanceof Error ? error.message : 'Failed to load rooms. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const filteredRooms = rooms
    .filter((room) => {
      const matchesSearch =
        room.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        room.description?.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesLive = !liveNowOnly || !!room.currentStream;
      return matchesSearch && matchesLive;
    })
    .sort((a, b) => Number(!!b.currentStream) - Number(!!a.currentStream));

  const liveNowCount = rooms.filter((room) => !!room.currentStream).length;

  return (
    <div className="min-h-screen bg-gray-50">
      <Appbar />

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6 flex justify-end">
          <DashboardNav />
        </div>
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4"
        >
          <div>
            <h1 className="text-4xl sm:text-5xl font-bold text-brand-ink mb-2">
              Browse Public Rooms
            </h1>
            <p className="text-gray-600">
              Join any public watch party below, or use a friend&apos;s invite link to join a private one
            </p>
          </div>
          {session && (
            <button
              onClick={() => router.push('/rooms/create')}
              className="px-6 py-3 bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-all flex items-center gap-2 font-semibold"
            >
              <Plus size={20} />
              Create Room
            </button>
          )}
        </motion.div>

        {/* Search */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="mb-6"
        >
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-gray-500" size={20} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search rooms..."
                className="w-full pl-12 pr-4 py-3 bg-white border border-gray-300 rounded-full text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-colors"
              />
            </div>
            <button
              type="button"
              onClick={() => setLiveNowOnly((v) => !v)}
              className={`px-4 py-3 rounded-full border font-medium transition-colors whitespace-nowrap ${
                liveNowOnly
                  ? 'bg-brand text-brand-ink border-brand'
                  : 'bg-white text-gray-700 border-gray-300 hover:border-brand/40 hover:bg-gray-50'
              }`}
            >
              Live now {liveNowCount > 0 ? `(${liveNowCount})` : ''}
            </button>
          </div>
        </motion.div>

        {/* Main Content Area */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="text-brand animate-spin" size={48} />
          </div>
        ) : (
          <>
            {error && (
              <div className="bg-red-50 border border-red-300 rounded-xl p-6 text-center mb-8">
                <p className="text-red-700">{error}</p>
              </div>
            )}

            {filteredRooms.length === 0 ? (
              <EmptyState
                title={searchQuery ? 'No rooms found' : 'No rooms available'}
                description={
                  searchQuery
                    ? 'Try adjusting your search terms or create a new room.'
                    : session
                      ? 'Be the first to create a watch party room and invite your friends!'
                      : 'Sign in to create or join watch party rooms.'
                }
                icon={Users}
                actions={
                  session && !searchQuery
                    ? [
                      {
                        label: 'Create Your First Room',
                        onClick: () => router.push('/dashboard'),
                        icon: Plus,
                        variant: 'primary',
                      },
                      {
                        label: 'Join Existing Room',
                        onClick: () => setShowJoinModal(true),
                        icon: Users,
                        variant: 'secondary',
                      },
                    ]
                    : []
                }
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredRooms.map((room, index) => (
                  <motion.div
                    key={room.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.1 }}
                    className="bg-white border border-gray-200 rounded-xl overflow-hidden hover:border-brand/30 hover:shadow-lg transition-all cursor-pointer group"
                    onClick={() => router.push(`/rooms/${room.id}`)}
                  >
                    {/* Room Thumbnail */}
                    {room.currentStream?.stream && (
                      <div className="relative h-48 overflow-hidden">
                        <Image
                          src={room.currentStream.customThumbnail || room.currentStream.stream.bigImg || room.currentStream.stream.smallImg || `https://img.youtube.com/vi/${room.currentStream.stream.extractedId}/maxresdefault.jpg`}
                          alt={room.currentStream.stream.title}
                          fill
                          className="object-cover group-hover:scale-110 transition-transform duration-500"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-gray-900/80 to-transparent" />
                      </div>
                    )}

                    {/* Room Info */}
                    <div className="p-6">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h3 className="text-gray-900 font-semibold text-lg line-clamp-2">
                          {room.name}
                        </h3>
                        {room.isPaid && (
                          <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold">
                            {room.currency || 'PKR'} {room.priceAmount ?? 0}
                          </span>
                        )}
                      </div>
                      {room.description && (
                        <p className="text-gray-600 text-sm mb-4 line-clamp-2">
                          {room.description}
                        </p>
                      )}

                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-4 text-gray-600">
                          <span className="flex items-center gap-1">
                            <Users size={16} />
                            {room._count.members}
                          </span>
                          <span>{room._count.streams} streams</span>
                        </div>
                        {room.currentStream && (
                          <span className="inline-flex items-center gap-1 text-brand-strong text-xs font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-brand-strong animate-pulse" />
                            Live now
                          </span>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Join Room Modal */}
      <JoinRoomModal isOpen={showJoinModal} onClose={() => setShowJoinModal(false)} />
    </div>
  );
}








