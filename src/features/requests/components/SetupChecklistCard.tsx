import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../authentication/AuthContext';
import { useSetupReminders } from '../../../shared/hooks/useSetupReminders';
import { ChevronRight, X } from '../../../shared/components/ui/icons';
import { REMINDER_CONSEQUENCES, REMINDER_TARGETS, reminderPath } from '../../../shared/utils/setupPaths';

/**
 * Admin-only Home card listing setup that's still left (PLX-303, PLX-295):
 * wizard steps the owner skipped, plus Jackett while it isn't configured.
 * Each row says what stays off until it's done and links to the Settings page
 * that finishes it. An item drops off once it's set up or dismissed; the card
 * disappears when nothing is left.
 */
export const SetupChecklistCard: React.FC = () => {
  const { user } = useAuth();
  const { reminders, dismiss } = useSetupReminders(!!user?.isAdmin);

  if (!user?.isAdmin || reminders.length === 0) return null;
  const [next] = reminders;

  return (
    <section
      data-testid="setup-checklist-card"
      aria-labelledby="setup-checklist-title"
      className="mr-4 sm:mr-6 lg:mr-8 rounded-xl border border-plex-orange/30 bg-plex-orange/5 px-4 py-3"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 id="setup-checklist-title" className="text-sm font-semibold text-white">Finish setting up</h2>
          <p className="text-sm text-gray-400">
            {reminders.length === 1 ? '1 thing left' : `${reminders.length} things left`}
          </p>
        </div>
        <Link
          to={reminderPath(next)}
          className="flex items-center gap-1 rounded-lg bg-plex-orange px-3 py-1.5 text-sm font-semibold text-black hover:bg-plex-orange/90 shrink-0"
        >
          Set up {REMINDER_TARGETS[next].label} <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
      <ul className="mt-3 divide-y divide-white/5">
        {reminders.map((item) => (
          <li key={item} className="flex items-start gap-3 py-2">
            <span aria-hidden="true" className="mt-1.5 h-2 w-2 rounded-full border border-plex-orange shrink-0" />
            <Link to={reminderPath(item)} className="min-w-0 flex-1 group">
              <span className="block text-sm text-white group-hover:text-plex-orange">
                {REMINDER_TARGETS[item].label}: <span className="text-gray-400">Not set</span>
              </span>
              <span className="block text-xs text-gray-400">{REMINDER_CONSEQUENCES[item]}</span>
            </Link>
            <button
              type="button"
              onClick={() => void dismiss(item)}
              aria-label={`Dismiss ${REMINDER_TARGETS[item].label}`}
              title="Dismiss"
              className="p-1 text-gray-500 hover:text-white shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

SetupChecklistCard.displayName = 'SetupChecklistCard';
