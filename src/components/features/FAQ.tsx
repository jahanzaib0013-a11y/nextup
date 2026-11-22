import { ChevronDown } from 'lucide-react';

// Every answer is checked against the code (join needs auth, private rooms
// are unlisted but joinable by link, only the creator controls playback,
// skip needs more than half the members). Keep them true when features change.
const faqs = [
  {
    q: 'Is NextUp free?',
    a: 'Yes. Creating rooms, inviting friends, queueing videos, voting and reactions are all free.',
  },
  {
    q: 'Do my friends need an account?',
    a: "Yes, a free one with email or Google. It's how the room knows whose vote and reaction is whose.",
  },
  {
    q: 'What can we watch?',
    a: 'Any YouTube video. Search from inside the room or paste a link, and it joins the queue.',
  },
  {
    q: 'Can I make a private room?',
    a: "Yes. Private rooms don't show up in Browse Rooms, so only people with your invite link can find them.",
  },
  {
    q: 'Who controls playback?',
    a: "The room's creator plays, pauses and seeks, and everyone's video follows in sync. Anyone in the room can vote to skip: once more than half the room votes, the most-upvoted video plays next.",
  },
];

const FAQ = () => {
  return (
    <section id="faq" className="py-24 bg-gradient-to-b from-brand/5 to-white">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <h2 className="text-4xl sm:text-5xl font-bold mb-12 text-center text-brand-ink">Questions</h2>
        <div className="max-w-3xl mx-auto divide-y divide-gray-200 border-y border-gray-200">
          {faqs.map(({ q, a }) => (
            <details key={q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold text-gray-900 [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown aria-hidden size={20} className="flex-none text-gray-500 transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-3 text-gray-600 leading-relaxed">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
};

export default FAQ;
