import React from 'react';
import { useSetupReminders } from '../../../shared/hooks/useSetupReminders';
import { ReminderDot } from '../../../shared/components/ui/ReminderDot';
import { REMINDER_TARGETS } from '../../../shared/utils/setupPaths';
import type { SetupReminderItem } from '../../../shared/types/capabilities';

const MESSAGES: Record<SetupReminderItem, string> = {
  appUrl: 'You skipped the public address during setup. Set the app URL below so links in emails and notifications open your server.',
  email: 'You skipped email during setup. Choose SMTP or Resend below and turn on email notifications so people hear when their requests arrive.',
  downloads: 'You skipped downloads during setup. Choose what downloads approved requests under Download with, then connect it below. Until then requests are kept but nothing downloads.',
  integrations: 'You skipped the extras during setup. Add a key below to turn on ratings, artwork, Trakt lists or written taste summaries. Jackett has its own page under Downloads.',
  jackett: 'Jackett isn\'t set up yet. Without it Drovie can\'t search your trackers, so requests can\'t find sources. Add its address and API key below, then switch it on. Dismiss this if you don\'t use Jackett.',
};

interface SetupReminderBannerProps {
  sectionId: string;
}

/**
 * Shown at the top of a Settings section that finishes a setup step the owner
 * skipped. It goes away once the step is set up, or when dismissed.
 */
export const SetupReminderBanner: React.FC<SetupReminderBannerProps> = ({ sectionId }) => {
  // Settings sections are admin-only.
  const { reminders, dismiss } = useSetupReminders(true);
  const here = reminders.filter((item) => REMINDER_TARGETS[item]?.section === sectionId);
  if (here.length === 0) return null;

  return (
    <div className="space-y-2 mb-4">
      {here.map((item) => (
        <div
          key={item}
          className="flex items-start gap-3 rounded-lg border border-plex-orange/40 bg-plex-orange/10 p-3 text-sm text-gray-200"
        >
          <ReminderDot label="Needs setup" className="mt-1.5 flex-shrink-0" />
          <p className="flex-1">{MESSAGES[item]}</p>
          <button
            type="button"
            onClick={() => void dismiss(item)}
            className="text-gray-400 hover:text-white text-sm flex-shrink-0"
          >
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
};

SetupReminderBanner.displayName = 'SetupReminderBanner';

export default SetupReminderBanner;
