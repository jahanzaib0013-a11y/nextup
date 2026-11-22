'use client';

import React from 'react';
import { signIn, useSession } from 'next-auth/react';
import { Music, Play } from 'lucide-react';
import { motion, useScroll, useTransform } from 'framer-motion';
import Image from 'next/image';
import { MagneticButton } from '@/src/components';
import RoomDemo from './RoomDemo';

const Hero = () => {
  const session = useSession();
  const { scrollY } = useScroll();
  const y1 = useTransform(scrollY, [0, 300], [0, 200]);
  const y2 = useTransform(scrollY, [0, 300], [0, -100]);

  return (
    <section className="relative min-h-screen flex items-center justify-center overflow-hidden pt-20">
      {/* Base Gradient Background */}
      <div className="absolute inset-0 bg-gradient-to-br from-white via-brand/5 to-white"></div>

      {/* Pattern Overlay */}
      <div
        className="absolute inset-0 opacity-10 z-10"
        style={{
          backgroundImage: `radial-gradient(circle at 2px 2px, rgba(0,0,0,0.12) 1px, transparent 0)`,
          backgroundSize: '40px 40px',
        }}
      ></div>

      {/* Background Image with Parallax */}
      <motion.div 
        style={{ y: y1 }}
        className="absolute inset-0 overflow-hidden z-5"
      >
        <Image
          src="https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=1920&q=80"
          alt="Decorative background"
          fill
          sizes="100vw"
          className="object-cover opacity-10"
          priority
        />
      </motion.div>

      {/* Static decorative icons - previously had infinite looping 3D-rotate
          animations (4 elements x 4 properties, forever, on every page load).
          That's continuous main-thread work the user never asked for and it
          made the page feel stuck; a static decorative icon reads fine. */}
      {/* md and up only: on phones they overlap the wrapped headline */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-15 hidden md:block">
        <div className="absolute top-20 left-10">
          <Music className="text-brand/30" size={60} />
        </div>
        <div className="absolute top-40 right-20">
          <Play className="text-brand-ink/20" size={50} />
        </div>
      </div>

      {/* Content */}
      <motion.div 
        style={{ y: y2 }}
        className="relative z-20 container mx-auto px-4 sm:px-6 lg:px-8 text-center"
      >
        <div className="max-w-4xl mx-auto">
          {/* Main Headline */}
          <motion.h1
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8 }}
            className="text-5xl sm:text-6xl lg:text-7xl font-bold mb-6 leading-tight"
          >
            <span className="text-brand-strong">
              Watch Together,
            </span>
            <br />
            <motion.span
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.2 }}
              className="text-brand-ink"
            >
              Wherever You Are
            </motion.span>
          </motion.h1>

          {/* Subheading */}
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.4 }}
            className="text-xl sm:text-2xl text-gray-700 mb-12 max-w-2xl mx-auto leading-relaxed"
          >
            Create a room, share the link, and watch YouTube videos in perfect sync with your friends — queue it up, vote on what plays next, and never say &quot;wait, pause it!&quot; again.
          </motion.p>
          
          {/* CTA Buttons */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.6 }}
            className="flex flex-col sm:flex-row gap-4 justify-center items-center mb-16 relative z-20"
          >
            {session.data?.user ? (
              <MagneticButton
                onClick={() => window.location.href = '/dashboard'}
                className="px-8 py-4 text-lg font-semibold bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-all"
              >
                Go to My Rooms
              </MagneticButton>
            ) : (
              <>
                <MagneticButton
                  onClick={() => window.location.href = '/signup'}
                  className="px-8 py-4 text-lg font-semibold bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-all"
                >
                  Get Started
                </MagneticButton>
                <MagneticButton
                  onClick={() => {
                    document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="px-8 py-4 text-lg font-semibold bg-white text-gray-700 border border-gray-300 rounded-full hover:bg-brand/5 hover:border-brand/40 transition-all"
                >
                  Learn More
                </MagneticButton>
              </>
            )}
          </motion.div>

        </div>

        {/* Product demo: shows the sync, reactions and voting the stats
            cards used to only list. Wider than the copy, at its design size */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.8 }}
          className="max-w-[960px] mx-auto"
        >
          <RoomDemo />
        </motion.div>
      </motion.div>
      
      {/* Fades the background image to white so the demo window runs into the
          white section below without a seam. z-16: over the image (z-5),
          pattern (z-10) and icons (z-15), under the content (z-20) */}
      <div className="absolute bottom-0 left-0 right-0 h-48 z-16 bg-gradient-to-t from-white to-transparent"></div>
    </section>
  );
};

export default Hero;

