import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle, ChevronLeft } from '../../../shared/components/ui/icons';
import { Card } from '../../../shared/components/ui/Card';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { CategoryId, SectionId } from '../config/categories';
import { SettingsRail } from './SettingsRail';
import { SettingsSearchBox } from './SettingsSearchBox';
import type { Setting } from '../../../shared/types/settings';

interface SettingsContainerProps {
  children: React.ReactNode;
  loading: boolean;
  error: string | null;
  success: string | null;
  /** The page title. */
  sectionName?: string;
  /** One line under the title. */
  description?: string;
  /** The group the page sits in, shown above the title. */
  groupName?: string;
  activeCategory?: CategoryId;
  activeSection?: SectionId;
  /** Every setting, for the search box. */
  settings?: Setting[];
}

/**
 * The settings layout: a rail of every page on wide screens, the page header,
 * and the page. Saving is the sticky bar's job (SettingsSaveBar). Phones get
 * a back link to the overview instead of the rail.
 */
export const SettingsContainer: React.FC<SettingsContainerProps> = ({
  children,
  loading,
  error,
  success,
  sectionName = 'Settings',
  description,
  groupName,
  activeCategory,
  activeSection,
  settings = []
}) => {
  const { leftOffset } = useSidebarLayout();

  const toast = (kind: 'error' | 'success', message: string) => (
    <div
      className="fixed top-[calc(var(--app-header-offset)+3rem)] right-0 z-40 px-4 sm:px-6 lg:px-8 transition-all duration-300 ease-in-out"
      style={{ left: `${leftOffset}px` }}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <div className="max-w-3xl mx-auto">
        <Card className={`p-4 backdrop-blur-sm shadow-lg ${kind === 'error' ? 'bg-red-900/20 border-red-600/30' : 'bg-green-900/20 border-green-600/30'}`}>
          <div className={`flex items-center space-x-2 ${kind === 'error' ? 'text-red-400' : 'text-green-400'}`}>
            {kind === 'error' ? <AlertCircle className="h-4 w-4 flex-shrink-0" /> : <CheckCircle className="h-4 w-4 flex-shrink-0" />}
            <span className="text-sm">{message}</span>
          </div>
        </Card>
      </div>
    </div>
  );

  return (
    <div className="bg-plex-black">
      <div
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 lg:flex lg:gap-8"
        style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)', paddingBottom: '2rem' }}
      >
        <aside className="hidden lg:block w-56 flex-shrink-0">
          <div className="sticky top-[calc(var(--app-header-offset)+1rem)] max-h-[calc(100vh-var(--app-header-offset)-2rem)] overflow-y-auto pb-4">
            <div className="mb-4">
              <SettingsSearchBox settings={settings} />
            </div>
            <SettingsRail activeCategory={activeCategory} activeSection={activeSection} />
          </div>
        </aside>

        <main className="flex-1 min-w-0">
          {activeSection && (
            <Link
              to="/settings"
              className="lg:hidden inline-flex items-center gap-1 text-sm text-gray-400 hover:text-white mb-3"
            >
              <ChevronLeft className="h-4 w-4" />
              Settings
            </Link>
          )}

          {!activeSection && (
            <div className="lg:hidden mb-4">
              <SettingsSearchBox settings={settings} />
            </div>
          )}

          <div className="mb-6">
            <div className="min-w-0">
              {groupName && (
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">{groupName}</p>
              )}
              <h1 className="text-2xl sm:text-3xl font-bold text-white">{sectionName}</h1>
              {description && <p className="text-sm text-gray-400 mt-1">{description}</p>}
            </div>
          </div>

          {error && toast('error', error)}
          {success && toast('success', success)}

          {loading ? (
            <div className="space-y-4" aria-busy="true">
              {[0, 1, 2].map(i => (
                <Card key={i} className="p-6 bg-plex-dark border-gray-700">
                  <div className="h-5 bg-plex-gray rounded w-1/3 mb-4" />
                  <div className="space-y-3">
                    <div className="h-4 bg-plex-gray rounded w-3/4" />
                    <div className="h-10 bg-plex-gray rounded" />
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
};

SettingsContainer.displayName = 'SettingsContainer';
