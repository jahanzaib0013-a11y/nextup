'use client';

import React, { useState, useEffect } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { motion, useScroll, useMotionValueEvent, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import { Menu, X, User, LogOut } from 'lucide-react';
import Logo from './Logo';
import MagneticButton from './MagneticButton';
import JoinRoomModal from '../features/JoinRoomModal';

const Appbar = () => {
  const session = useSession();
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const { scrollY } = useScroll();

  // Listen for join room event
  useEffect(() => {
    const handleOpenJoin = () => setShowJoinModal(true);
    window.addEventListener('open-join-room', handleOpenJoin);
    return () => window.removeEventListener('open-join-room', handleOpenJoin);
  }, []);

  useMotionValueEvent(scrollY, 'change', (latest) => {
    setIsScrolled(latest > 50);
  });

  // App-level navigation lives in the dashboard sub-nav (Browse/My Rooms).

  return (
    <>
      <motion.nav
        initial={{ y: -100 }}
        animate={{ y: 0 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
          isScrolled
            ? 'bg-white/95 backdrop-blur-xl border-b border-gray-200 shadow-md'
            : 'bg-white/80 backdrop-blur-lg border-b border-gray-100'
        }`}
      >
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-20">
            {/* Logo */}
            <motion.div
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="flex items-center"
            >
              {/* A real link: goes home from any page, and is keyboard-reachable */}
              <Link href="/" aria-label="NextUp home" onClick={() => setIsMobileMenuOpen(false)}>
                <Logo size="md" showText={true} />
              </Link>
            </motion.div>

            {/* Auth Buttons - Desktop */}
            <div className="hidden md:flex items-center gap-3">
              {session.data?.user ? (
                <motion.div
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.3 }}
                >
                  <MagneticButton
                    onClick={() => signOut()}
                    className="px-4 py-2 text-sm font-medium text-gray-700 hover:text-gray-900 transition-colors flex items-center gap-2 rounded-full hover:bg-gray-100"
                  >
                    <LogOut size={16} />
                    <span>Sign Out</span>
                  </MagneticButton>
                </motion.div>
              ) : (
                <>
                  <MagneticButton
                    onClick={() => window.location.href = '/login'}
                    className="px-4 py-2 text-sm font-medium text-gray-700 hover:text-gray-900 transition-colors flex items-center gap-2 rounded-full hover:bg-gray-100"
                  >
                    <span>Sign In</span>
                  </MagneticButton>
                  <MagneticButton
                    onClick={() => window.location.href = '/signup'}
                    className="px-6 py-2.5 text-sm font-semibold bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-all flex items-center gap-2"
                  >
                    <User size={16} />
                    <span>Sign Up</span>
                  </MagneticButton>
                </>
              )}
            </div>

            {/* Mobile Menu Button */}
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="lg:hidden p-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-100 transition-colors"
              aria-label="Toggle menu"
            >
              <AnimatePresence mode="wait">
                {isMobileMenuOpen ? (
                  <motion.div
                    key="close"
                    initial={{ rotate: -90, opacity: 0 }}
                    animate={{ rotate: 0, opacity: 1 }}
                    exit={{ rotate: 90, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    <X size={24} />
                  </motion.div>
                ) : (
                  <motion.div
                    key="menu"
                    initial={{ rotate: 90, opacity: 0 }}
                    animate={{ rotate: 0, opacity: 1 }}
                    exit={{ rotate: -90, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    <Menu size={24} />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.button>
        </div>
        </div>

        {/* Mobile Menu */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3 }}
              className="lg:hidden overflow-hidden border-t border-gray-200 bg-white/95 backdrop-blur-xl"
            >
              <div className="container mx-auto px-4 py-4 space-y-2">
                <div>
                  {session.data?.user ? (
                    <motion.button
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.3 }}
                      onClick={() => signOut()}
                      className="w-full flex items-center gap-3 px-4 py-3 text-sm font-medium text-gray-700 hover:text-gray-900 hover:bg-gray-100 rounded-full transition-colors"
                    >
                      <LogOut size={20} />
                      <span>Sign Out</span>
                    </motion.button>
                  ) : (
                    <>
                      <motion.button
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.3, delay: 0.1 }}
                        onClick={() => window.location.href = '/login'}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-gray-700 hover:text-gray-900 hover:bg-gray-100 rounded-full transition-colors mb-2"
                      >
                        <span>Sign In</span>
                      </motion.button>
                      <motion.button
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.3, delay: 0.2 }}
                        onClick={() => window.location.href = '/signup'}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-all"
                      >
                        <User size={20} />
                        <span>Sign Up</span>
                      </motion.button>
                    </>
                  )}
                </div>
    </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.nav>

      {/* Spacer to prevent content from going under fixed navbar */}
      <div className="h-20" />

      {/* Join Room Modal */}
      <JoinRoomModal isOpen={showJoinModal} onClose={() => setShowJoinModal(false)} />
    </>
  );
};

export default Appbar;