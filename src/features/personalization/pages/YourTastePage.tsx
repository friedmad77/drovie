import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { TasteProfilePage } from './TasteProfilePage';
import { PersonalizationPage } from './PersonalizationPage';

type TasteTab = 'profile' | 'tune';

const TABS: { id: TasteTab; label: string; path: string }[] = [
  { id: 'profile', label: 'Profile', path: '/personalization/profile' },
  { id: 'tune', label: 'Tune', path: '/personalization' },
];

/**
 * "Your taste": what Drovie has learned about you (Profile) and the controls that shape
 * For You (Tune), on one page. The two old URLs stay as the tab addresses so existing
 * links keep working.
 */
export const YourTastePage: React.FC = () => {
  const { pathname } = useLocation();
  const current: TasteTab = pathname.replace(/\/$/, '').endsWith('/profile') ? 'profile' : 'tune';

  return (
    <div
      className="min-h-screen bg-plex-black text-white px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24 lg:pb-8"
      style={{ paddingTop: 'calc(var(--app-header-offset) + 1.5rem)' }}
    >
      <div className="max-w-3xl mx-auto">
        <h1 className="text-2xl lg:text-3xl font-bold mb-4">Your taste</h1>
        <nav aria-label="Your taste views" className="flex gap-1 border-b border-white/10 mb-6">
          {TABS.map(t => {
            const selected = t.id === current;
            return (
              <Link
                key={t.id}
                to={t.path}
                aria-current={selected ? 'page' : undefined}
                className={`relative px-4 py-2 text-sm font-medium transition-colors ${
                  selected ? 'text-plex-orange' : 'text-gray-400 hover:text-white'
                }`}
              >
                {t.label}
                {selected && <span aria-hidden className="absolute left-0 right-0 -bottom-px h-0.5 bg-plex-orange" />}
              </Link>
            );
          })}
        </nav>
        {current === 'profile' ? <TasteProfilePage embedded /> : <PersonalizationPage embedded />}
      </div>
    </div>
  );
};

YourTastePage.displayName = 'YourTastePage';
