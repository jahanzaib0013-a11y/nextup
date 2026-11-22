'use client';

import React from 'react';
import { Mail, Heart } from 'lucide-react';
import { motion } from 'framer-motion';
import Logo from './Logo';

const Footer = () => {
  const currentYear = new Date().getFullYear();

  // Only links that go somewhere; the old '#' placeholders (Pricing, Blog,
  // Careers, Privacy, Terms, Twitter, GitHub...) were removed. Add them back
  // with real URLs when those pages exist.
  const socialLinks = [
    {
      icon: Mail,
      label: 'Email',
      href: 'mailto:contact@nextup.com',
    },
  ];

  return (
    <footer className="bg-gray-50 border-t border-gray-200 relative">
      {/* Background Pattern */}
      <div
        className="absolute inset-0 opacity-5"
        style={{
          backgroundImage: `radial-gradient(circle at 2px 2px, rgba(0,0,0,0.15) 1px, transparent 0)`,
          backgroundSize: '40px 40px',
        }}
      ></div>

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="py-12">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8 mb-8">
            {/* Brand Column */}
            <div className="lg:col-span-2">
              <Logo size="lg" showText={true} />
              <p className="text-gray-600 mt-4 max-w-md">
                Create a room, share the link, and watch YouTube videos in perfect sync with your friends — wherever they are.
              </p>
              <div className="flex gap-4 mt-6">
                {socialLinks.map((social, index) => {
                  const IconComponent = social.icon;
                  return (
                    <motion.a
                      key={index}
                      href={social.href}
                      aria-label={social.label}
                      whileHover={{ scale: 1.1, y: -2 }}
                      whileTap={{ scale: 0.95 }}
                      className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center text-gray-600 hover:text-brand-ink hover:border-brand/40 hover:bg-brand/10 transition-all"
                    >
                      <IconComponent size={20} />
                    </motion.a>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom Bar */}
          <div className="pt-8 border-t border-gray-200 flex flex-col sm:flex-row justify-between items-center gap-4">
            <p className="text-gray-600 text-sm">
              © {currentYear} NextUp. All rights reserved.
            </p>
            <div className="flex items-center gap-2 text-gray-600 text-sm">
              <Heart size={16} className="text-brand" />
              <span>Made for watching together</span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;

