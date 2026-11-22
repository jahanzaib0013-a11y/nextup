'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Compass, LayoutGrid } from 'lucide-react';

const items = [
  { href: '/rooms', label: 'Browse Rooms', icon: Compass },
  { href: '/dashboard', label: 'My Rooms', icon: LayoutGrid },
];

export default function DashboardNav() {
  const pathname = usePathname();

  return (
    <nav className="inline-flex items-center" aria-label="Rooms navigation">
      <div className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white/90 p-1 shadow-sm">
        {items.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href === '/rooms' && pathname.startsWith('/rooms'));
          return (
            <Link
              key={href}
              href={href}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                active
                  ? 'bg-gray-900 text-white'
                  : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
              }`}
            >
              <Icon size={15} className={active ? 'text-white' : 'text-gray-500'} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
