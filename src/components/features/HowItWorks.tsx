'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';

// Three plain steps: the hero demo already shows sync, voting and reactions,
// so this section only says how to get there.
const steps = [
  {
    title: 'Create a room',
    description: 'Sign up free with email or Google, then start a room in a couple of clicks.',
  },
  {
    title: 'Share the link',
    description: 'Friends join from your invite link. No downloads, nothing to install.',
  },
  {
    title: 'Watch, vote, react',
    description: 'Queue anything from YouTube, upvote what plays next, vote to skip and react — all in sync.',
  },
];

const HowItWorks = () => {
  return (
    <section id="how-it-works" className="py-24 bg-gradient-to-b from-white to-brand/5">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="text-center mb-16"
        >
          <h2 className="text-4xl sm:text-5xl font-bold mb-4 text-brand-ink">How it works</h2>
          <p className="text-lg sm:text-xl text-gray-600 max-w-2xl mx-auto">
            Your first watch party is running in under a minute.
          </p>
        </motion.div>

        <ol className="grid gap-10 md:grid-cols-3 max-w-5xl mx-auto">
          {steps.map((step, index) => (
            <motion.li
              key={step.title}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: index * 0.1 }}
              className="text-center md:text-left"
            >
              <span
                aria-hidden
                className="inline-flex w-10 h-10 mb-4 items-center justify-center rounded-full bg-brand text-brand-ink font-bold"
              >
                {index + 1}
              </span>
              <h3 className="text-xl font-semibold text-gray-900 mb-2">{step.title}</h3>
              <p className="text-gray-600 leading-relaxed">{step.description}</p>
            </motion.li>
          ))}
        </ol>

        <div className="mt-16 text-center">
          {/* /rooms/create sends logged-out visitors to /login itself */}
          <Link
            href="/rooms/create"
            className="inline-flex px-8 py-4 text-lg font-semibold bg-brand hover:bg-brand-dark text-brand-ink rounded-full transition-colors"
          >
            Create a room
          </Link>
        </div>
      </div>
    </section>
  );
};

export default HowItWorks;
