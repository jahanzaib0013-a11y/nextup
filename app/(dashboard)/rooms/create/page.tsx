'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Image from 'next/image';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Appbar, useToast } from '@/src/components';
import { Loader2, Lock, Globe, Search, X, Play, Video, CheckCircle2, ImagePlus } from 'lucide-react';
import { getApiErrorMessage } from '@/src/lib/utils';
import { motion } from 'framer-motion';
import { z } from 'zod';

const CreateRoomSchema = z.object({
  name: z.string().min(1, 'Room name is required').max(100, 'Room name must be less than 100 characters'),
  description: z.string().max(500, 'Description must be less than 500 characters').optional(),
  isPublic: z.boolean().default(true),
  isPaid: z.boolean().default(false),
  priceAmount: z.coerce.number().int().positive().max(100000000).optional(),
  currency: z.string().trim().min(3).max(10).default('PKR'),
}).superRefine((data, ctx) => {
  if (data.isPaid && (!data.priceAmount || data.priceAmount <= 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['priceAmount'], message: 'Price is required for paid rooms' });
  }
});

type CreateRoomInput = z.infer<typeof CreateRoomSchema>;

interface Video {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  channelTitle: string;
  duration?: string;
}

export default function CreateRoomPage() {
  const { status } = useSession();
  const router = useRouter();
  const { addToast } = useToast();

  const [formData, setFormData] = useState<CreateRoomInput>({
    name: '',
    description: '',
    isPublic: true,
    isPaid: false,
    priceAmount: undefined,
    currency: 'PKR',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof CreateRoomInput, string>>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Video[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedVideo, setSelectedVideo] = useState<Video | null>(null);
  const [customThumbnailUrl, setCustomThumbnailUrl] = useState('');
  const [isUploadingThumbnail, setIsUploadingThumbnail] = useState(false);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login');
    }
  }, [status, router]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;

    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));

    if (errors[name as keyof CreateRoomInput]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[name as keyof CreateRoomInput];
        return newErrors;
      });
    }
  };

  const fetchSearchResults = useCallback(async (q: string) => {
    const query = q.trim();
    if (!query) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    try {
      setIsSearching(true);
      const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`, {
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, data, 'Failed to search videos'));
      }

      const result = data.data || data;
      setSearchResults(Array.isArray(result?.videos) ? result.videos : []);
    } catch (err) {
      console.error('Error searching videos:', err);
      addToast(err instanceof Error ? err.message : 'Failed to search videos', 'error');
    } finally {
      setIsSearching(false);
    }
  }, [addToast]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    const timer = setTimeout(() => {
      void fetchSearchResults(q);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, fetchSearchResults]);

  const handleThumbnailUpload = async (file: File) => {
    try {
      setIsUploadingThumbnail(true);
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads/thumbnail', { method: 'POST', credentials: 'include', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(getApiErrorMessage(res, data, 'Failed to upload thumbnail'));
      const url = data?.data?.url || data?.url;
      if (typeof url !== 'string' || !url) throw new Error('Invalid upload response');
      setCustomThumbnailUrl(url);
      addToast('Thumbnail uploaded', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to upload thumbnail', 'error');
    } finally {
      setIsUploadingThumbnail(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    try {
      const validatedData = CreateRoomSchema.parse(formData);
      setIsSubmitting(true);

      const response = await fetch('/api/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          ...validatedData,
          ...(selectedVideo
            ? {
                initialStream: {
                  url: selectedVideo.url,
                  title: selectedVideo.title,
                  ...(customThumbnailUrl ? { customThumbnail: customThumbnailUrl } : {}),
                },
              }
            : {}),
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, data, 'Failed to create room'));
      }

      const room = data.data || data;
      if (!room?.id) {
        throw new Error('Invalid response from server');
      }

      addToast(
        selectedVideo ? 'Room created with your first video!' : 'Room created successfully!',
        'success'
      );
      router.push(`/rooms/${room.id}`);
    } catch (err) {
      if (err instanceof z.ZodError) {
        const fieldErrors: Partial<Record<keyof CreateRoomInput, string>> = {};
        err.issues.forEach((issue) => {
          if (issue.path[0]) {
            fieldErrors[issue.path[0] as keyof CreateRoomInput] = issue.message;
          }
        });
        setErrors(fieldErrors);
      } else {
        addToast(err instanceof Error ? err.message : 'Failed to create room', 'error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="text-brand animate-spin" size={48} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Appbar />

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-5xl mx-auto"
        >
          <h1 className="text-4xl sm:text-5xl font-bold text-brand-ink mb-3">
            Create Watch Party Room
          </h1>
          <p className="text-gray-600 text-lg mb-8">
            Set up your room, search a YouTube video, and select it before creating.
          </p>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white border border-gray-200 rounded-xl p-6 sm:p-8"
          >
            <form onSubmit={handleSubmit} className="space-y-8">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="space-y-6">
                  <div>
                    <label htmlFor="name" className="block text-gray-700 font-semibold mb-2">
                      Room Name <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      id="name"
                      name="name"
                      value={formData.name}
                      onChange={handleChange}
                      placeholder="My Awesome Watch Party"
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-300 rounded-full text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-colors"
                      disabled={isSubmitting}
                    />
                    {errors.name && (
                      <p className="mt-1 text-sm text-red-600">{errors.name}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="description" className="block text-gray-700 font-semibold mb-2">
                      Description (Optional)
                    </label>
                    <textarea
                      id="description"
                      name="description"
                      value={formData.description}
                      onChange={handleChange}
                      placeholder="What's this room about?"
                      rows={4}
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-300 rounded-xl text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-colors resize-none"
                      disabled={isSubmitting}
                    />
                    {errors.description && (
                      <p className="mt-1 text-sm text-red-600">{errors.description}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-gray-700 font-semibold mb-4">
                      Privacy Setting
                    </label>
                    <div className="space-y-3">
                      <label className="flex items-center gap-3 p-4 bg-gray-50 border border-gray-300 rounded-xl cursor-pointer hover:border-brand/40 transition-colors">
                        <input
                          type="radio"
                          name="isPublic"
                          value="true"
                          checked={formData.isPublic === true}
                          onChange={() => setFormData((prev) => ({ ...prev, isPublic: true }))}
                          disabled={isSubmitting}
                          className="sr-only"
                        />
                        <div className={`flex-1 flex items-center gap-3 ${formData.isPublic ? 'text-gray-900' : 'text-gray-500'}`}>
                          <Globe size={20} className={formData.isPublic ? 'text-brand' : ''} />
                          <div>
                            <div className="font-medium">Public Room</div>
                            <div className="text-sm">Anyone can find and join this room</div>
                          </div>
                        </div>
                        {formData.isPublic && (
                          <div className="w-4 h-4 bg-brand rounded-full border-2 border-brand/40"></div>
                        )}
                      </label>

                      <label className="flex items-center gap-3 p-4 bg-gray-50 border border-gray-300 rounded-xl cursor-pointer hover:border-brand/40 transition-colors">
                        <input
                          type="radio"
                          name="isPublic"
                          value="false"
                          checked={formData.isPublic === false}
                          onChange={() => setFormData((prev) => ({ ...prev, isPublic: false }))}
                          disabled={isSubmitting}
                          className="sr-only"
                        />
                        <div className={`flex-1 flex items-center gap-3 ${!formData.isPublic ? 'text-gray-900' : 'text-gray-500'}`}>
                          <Lock size={20} className={!formData.isPublic ? 'text-brand' : ''} />
                          <div>
                            <div className="font-medium">Private Room</div>
                            <div className="text-sm">Only people with the room link can join</div>
                          </div>
                        </div>
                        {!formData.isPublic && (
                          <div className="w-4 h-4 bg-brand rounded-full border-2 border-brand/40"></div>
                        )}
                      </label>
                    </div>

                    <div>
                      <label className="block text-gray-700 font-semibold mb-4">Room Access</label>
                      <div className="space-y-3">
                        <label className="flex items-center gap-3 p-4 bg-gray-50 border border-gray-300 rounded-xl cursor-pointer hover:border-brand/40 transition-colors">
                          <input
                            type="radio"
                            name="isPaid"
                            checked={formData.isPaid === false}
                            onChange={() => setFormData((prev) => ({ ...prev, isPaid: false, priceAmount: undefined }))}
                            disabled={isSubmitting}
                            className="sr-only"
                          />
                          <div className={`flex-1 ${!formData.isPaid ? 'text-gray-900' : 'text-gray-500'}`}>
                            <div className="font-medium">Free Room</div>
                            <div className="text-sm">Anyone allowed by room privacy can join</div>
                          </div>
                          {!formData.isPaid && <div className="w-4 h-4 bg-brand rounded-full border-2 border-brand/40"></div>}
                        </label>

                        <label className="flex items-center gap-3 p-4 bg-gray-50 border border-gray-300 rounded-xl cursor-pointer hover:border-brand/40 transition-colors">
                          <input
                            type="radio"
                            name="isPaid"
                            checked={formData.isPaid === true}
                            onChange={() => setFormData((prev) => ({ ...prev, isPaid: true, priceAmount: prev.priceAmount ?? 100 }))}
                            disabled={isSubmitting}
                            className="sr-only"
                          />
                          <div className={`flex-1 ${formData.isPaid ? 'text-gray-900' : 'text-gray-500'}`}>
                            <div className="font-medium">Paid Room (One-time access)</div>
                            <div className="text-sm">Users pay once via Safepay to unlock this room</div>
                          </div>
                          {formData.isPaid && <div className="w-4 h-4 bg-brand rounded-full border-2 border-brand/40"></div>}
                        </label>
                      </div>

                      {formData.isPaid && (
                        <div className="mt-3 grid grid-cols-3 gap-3">
                          <div className="col-span-2">
                            <label htmlFor="priceAmount" className="block text-sm font-medium text-gray-700 mb-1">Price <span className="text-red-600">*</span></label>
                            <input
                              id="priceAmount"
                              type="number"
                              min={1}
                              step={1}
                              value={formData.priceAmount ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setFormData((prev) => ({ ...prev, priceAmount: val === '' ? undefined : Number(val) }));
                                if (errors.priceAmount) setErrors((prev) => { const n = { ...prev }; delete n.priceAmount; return n; });
                              }}
                              className="w-full px-4 py-3 bg-gray-50 border border-gray-300 rounded-xl text-gray-900 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                              placeholder="100"
                              disabled={isSubmitting}
                            />
                            {errors.priceAmount && <p className="mt-1 text-sm text-red-600">{errors.priceAmount}</p>}
                          </div>
                          <div>
                            <label htmlFor="currency" className="block text-sm font-medium text-gray-700 mb-1">Currency</label>
                            <input
                              id="currency"
                              type="text"
                              value={formData.currency}
                              onChange={(e) => setFormData((prev) => ({ ...prev, currency: e.target.value.toUpperCase() }))}
                              className="w-full px-4 py-3 bg-gray-50 border border-gray-300 rounded-xl text-gray-900 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                              placeholder="PKR"
                              disabled={isSubmitting}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-gray-700 font-semibold mb-2">
                      First Video <span className="text-gray-400 font-normal">(optional)</span>
                    </label>
                    <p className="text-sm text-gray-600 mb-3">
                      Search YouTube and select a video to start playing when the room is created.
                    </p>

                    {selectedVideo && (
                      <div className="mb-4 rounded-xl border border-brand/30 bg-brand/5 p-3">
                        <div className="flex items-start gap-3">
                          <div className="relative w-28 aspect-video rounded-lg overflow-hidden bg-gray-100 border border-gray-200 shrink-0">
                            <Image
                              src={customThumbnailUrl || (selectedVideo.thumbnail?.startsWith('//') ? `https:${selectedVideo.thumbnail}` : (selectedVideo.thumbnail || '/placeholder.png'))}
                              alt={selectedVideo.title}
                              fill
                              sizes="112px"
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-brand-strong mb-1 inline-flex items-center gap-1">
                              <CheckCircle2 size={14} /> Selected
                            </p>
                            <p className="text-sm font-semibold text-gray-900 line-clamp-2">{selectedVideo.title}</p>
                            <p className="text-xs text-gray-600 line-clamp-1 mt-0.5">{selectedVideo.channelTitle}</p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <label className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${isUploadingThumbnail || isSubmitting ? 'opacity-50 pointer-events-none' : 'bg-white border-gray-200 text-gray-700 hover:border-brand/40 hover:text-brand-strong'}`}>
                                {isUploadingThumbnail ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
                                {customThumbnailUrl ? 'Change thumbnail' : 'Custom thumbnail'}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,image/gif"
                                  className="hidden"
                                  disabled={isSubmitting || isUploadingThumbnail}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.target.value = '';
                                    if (f) void handleThumbnailUpload(f);
                                  }}
                                />
                              </label>
                              {customThumbnailUrl && (
                                <button
                                  type="button"
                                  onClick={() => setCustomThumbnailUrl('')}
                                  className="text-xs text-gray-500 hover:text-gray-800"
                                  disabled={isSubmitting || isUploadingThumbnail}
                                >
                                  Remove custom
                                </button>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => { setSelectedVideo(null); setCustomThumbnailUrl(''); }}
                            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-white border border-transparent hover:border-gray-200"
                            aria-label="Remove selected video"
                            title="Remove selected video"
                            disabled={isSubmitting}
                          >
                            <X size={16} />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="relative">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search YouTube videos..."
                        className="w-full pl-10 pr-12 py-3 bg-gray-50 border border-gray-300 rounded-xl text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 transition-colors"
                        disabled={isSubmitting}
                      />
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">
                        {isSearching ? <Loader2 className="animate-spin" size={18} /> : <Search size={18} />}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-200 bg-gray-50/50 p-3 min-h-[20rem]">
                    {isSearching && searchResults.length === 0 ? (
                      <div className="h-72 flex flex-col items-center justify-center text-gray-500 gap-3">
                        <Loader2 className="animate-spin text-brand" size={28} />
                        <p className="text-sm">Searching...</p>
                      </div>
                    ) : searchResults.length > 0 ? (
                      <div className="grid grid-cols-2 gap-3 max-h-[28rem] overflow-y-auto pr-1">
                        {searchResults.map((video) => {
                          const isSelected = selectedVideo?.id === video.id;
                          return (
                            <button
                              key={video.id}
                              type="button"
                              onClick={() => { setSelectedVideo(video); setCustomThumbnailUrl(''); }}
                              disabled={isSubmitting}
                              className={`text-left rounded-xl border bg-white hover:shadow-md transition-all p-2.5 disabled:opacity-50 ${isSelected ? 'border-brand ring-2 ring-brand/20' : 'border-gray-200 hover:border-brand/30'}`}
                            >
                              <div className="relative aspect-video rounded-lg overflow-hidden mb-2 border border-gray-200 bg-gray-100">
                                <Image
                                  src={video.thumbnail?.startsWith('//') ? `https:${video.thumbnail}` : (video.thumbnail || '/placeholder.png')}
                                  alt={video.title}
                                  fill
                                  sizes="(max-width: 1024px) 50vw, 25vw"
                                  className="object-cover"
                                />
                                {isSelected && (
                                  <div className="absolute inset-0 bg-brand/15 flex items-center justify-center">
                                    <span className="bg-white/95 text-brand-strong text-xs font-semibold px-2 py-1 rounded-full inline-flex items-center gap-1">
                                      <CheckCircle2 size={13} /> Selected
                                    </span>
                                  </div>
                                )}
                              </div>
                              <p className="text-xs font-semibold text-gray-900 line-clamp-2 min-h-[2rem]">{video.title}</p>
                              <p className="text-[11px] text-gray-600 mt-1 line-clamp-1">{video.channelTitle}</p>
                              <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-strong">
                                <Play size={13} />
                                <span>{isSelected ? 'Selected' : 'Select video'}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : searchQuery.trim() ? (
                      <div className="h-72 flex flex-col items-center justify-center text-gray-500 gap-2 text-center px-4">
                        <Search size={28} className="text-gray-300" />
                        <p className="text-sm">No results found. Try another search.</p>
                      </div>
                    ) : (
                      <div className="h-72 flex flex-col items-center justify-center text-gray-500 gap-2 text-center px-4">
                        <Search size={28} className="text-gray-300" />
                        <p className="text-sm font-medium text-gray-700">Search and select a video</p>
                        <p className="text-xs text-gray-500">Type in the search box to find a YouTube video for your room.</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex gap-4 pt-4 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => router.back()}
                  disabled={isSubmitting}
                  className="flex-1 px-6 py-3 bg-gray-100 text-gray-700 rounded-full hover:bg-gray-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 px-6 py-3 bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-all disabled:opacity-50 disabled:cursor-not-allowed font-semibold flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="animate-spin" size={20} />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Video size={20} />
                      {selectedVideo ? 'Create Room & Start Video' : 'Create Room'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
