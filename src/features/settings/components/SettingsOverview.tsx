import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from '../../../shared/components/ui/icons';
import * as Icons from '../../../shared/components/ui/icons';
import { categories, sectionPath, SectionId } from '../config/categories';
import { useCapabilities } from '../../../shared/hooks/useCapabilities';
import { useSetupReminders } from '../../../shared/hooks/useSetupReminders';
import { ReminderDot } from '../../../shared/components/ui/ReminderDot';
import { remindersForSection } from '../../../shared/utils/setupPaths';
import { useUpdateNotice } from '../../../shared/hooks/useUpdateNotice';
import type { Capabilities } from '../../../shared/types/capabilities';

type IconType = React.ComponentType<{ className?: string }>;
const iconFor = (name: string): IconType | null =>
  (Icons as unknown as Record<string, IconType>)[name] ?? null;

/** Pages whose integration is optional and can be checked as set up or not. */
const SETUP_CHECKS: Partial<Record<SectionId, (c: Capabilities) => boolean>> = {
  indexer: c => c.torrentSearch,
  download_client: c => c.downloads,
  email: c => c.email,
};

/**
 * /settings: every group and page on one screen, with what still needs
 * setting up. On a phone this is the settings menu.
 */
export const SettingsOverview: React.FC = () => {
  const capabilities = useCapabilities();
  const { reminders } = useSetupReminders(true);
  const update = useUpdateNotice(true);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
      {categories.map(category => {
        const Icon = iconFor(category.icon);
        return (
          <section
            key={category.id}
            aria-labelledby={`settings-group-${category.id}`}
            className="rounded-lg border border-plex-gray-light bg-plex-dark p-4"
          >
            <div className="flex items-start gap-3 mb-3">
              {Icon && <Icon className="h-5 w-5 text-plex-orange mt-0.5 flex-shrink-0" />}
              <div>
                <h2 id={`settings-group-${category.id}`} className="text-base font-semibold text-white">{category.name}</h2>
                <p className="text-xs text-gray-400 mt-0.5">{category.description}</p>
              </div>
            </div>
            <ul className="divide-y divide-plex-gray-light/60">
              {category.sections.map(section => {
                const check = SETUP_CHECKS[section.id];
                const notSetUp = !!capabilities && !!check && !check(capabilities);
                const flagged = remindersForSection(reminders, category.id, section.id).length > 0;
                return (
                  <li key={section.id}>
                    <Link
                      to={sectionPath(category.id, section.id)}
                      className="flex items-center gap-3 py-2.5 group"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-white group-hover:text-plex-orange flex items-center gap-2">
                          {section.name}
                          {flagged && <ReminderDot label="Needs setup" />}
                          {!flagged && section.id === 'updates' && update.available && <ReminderDot label="Update available" />}
                        </p>
                        <p className="text-xs text-gray-500 truncate">{section.description}</p>
                      </div>
                      {notSetUp && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded border border-gray-600/50 text-gray-400 flex-shrink-0">
                          Not set up
                        </span>
                      )}
                      <ChevronRight className="h-4 w-4 text-gray-500 flex-shrink-0" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

SettingsOverview.displayName = 'SettingsOverview';
