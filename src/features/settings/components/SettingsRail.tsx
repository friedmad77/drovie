import React from 'react';
import { Link } from 'react-router-dom';
import { categories, sectionPath, CategoryId, SectionId } from '../config/categories';
import { useSetupReminders } from '../../../shared/hooks/useSetupReminders';
import { ReminderDot } from '../../../shared/components/ui/ReminderDot';
import { remindersForSection } from '../../../shared/utils/setupPaths';
import { useUpdateNotice } from '../../../shared/hooks/useUpdateNotice';

interface SettingsRailProps {
  activeCategory?: CategoryId;
  activeSection?: SectionId;
}

/** Desktop settings navigation: every page, grouped, always visible. */
export const SettingsRail: React.FC<SettingsRailProps> = ({ activeCategory, activeSection }) => {
  const { reminders } = useSetupReminders(true);
  const update = useUpdateNotice(true);
  const onOverview = !activeSection;

  return (
    <nav aria-label="Settings" className="space-y-5 text-sm">
      <Link
        to="/settings"
        aria-current={onOverview ? 'page' : undefined}
        className={`block rounded-md px-3 py-1.5 font-medium ${
          onOverview ? 'bg-plex-orange/15 text-plex-orange' : 'text-gray-300 hover:bg-white/5 hover:text-white'
        }`}
      >
        Overview
      </Link>
      {categories.map(category => (
        <div key={category.id}>
          <p className="px-3 mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{category.name}</p>
          <ul>
            {category.sections.map(section => {
              const active = category.id === activeCategory && section.id === activeSection;
              const flagged = remindersForSection(reminders, category.id, section.id).length > 0;
              const updateDot = section.id === 'updates' && update.available;
              return (
                <li key={section.id}>
                  <Link
                    to={sectionPath(category.id, section.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center justify-between gap-2 rounded-md px-3 py-1.5 ${
                      active ? 'bg-plex-orange/15 text-plex-orange font-medium' : 'text-gray-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <span className="truncate">{section.name}</span>
                    {flagged && <ReminderDot label="Needs setup" className="flex-shrink-0" />}
                    {!flagged && updateDot && <ReminderDot label="Update available" className="flex-shrink-0" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
};

SettingsRail.displayName = 'SettingsRail';
