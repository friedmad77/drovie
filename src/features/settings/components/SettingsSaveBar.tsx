import React from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

interface SettingsSaveBarProps {
  /** How many changes are waiting, across every settings page. */
  count: number;
  /** Other pages that hold some of those changes, by name. */
  otherPages: string[];
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}

/**
 * The one way to save on a settings page. It appears as soon as something
 * changes and stays until the change is saved or discarded. Edits made on one
 * page survive moving to another, so the bar says where the rest are.
 */
export const SettingsSaveBar: React.FC<SettingsSaveBarProps> = ({ count, otherPages, saving, onSave, onDiscard }) => {
  const { leftOffset } = useSidebarLayout();
  const { isDesktop } = useViewportDetection();
  if (count === 0 && !saving) return null;

  const summary = count === 1 ? '1 unsaved change' : `${count} unsaved changes`;
  const elsewhere = otherPages.length > 0 ? `, including ${otherPages.join(', ')}` : '';

  return (
    <div
      className="fixed right-0 z-[140] px-4 sm:px-6 lg:px-8 pointer-events-none"
      style={{
        left: `${leftOffset}px`,
        bottom: isDesktop ? '1rem' : 'calc(4.5rem + env(safe-area-inset-bottom, 0px))'
      }}
    >
      <div
        role="region"
        aria-label="Unsaved changes"
        className="pointer-events-auto max-w-3xl mx-auto flex items-center gap-3 rounded-lg border border-plex-orange/40 bg-plex-dark/95 backdrop-blur px-4 py-3 shadow-xl shadow-black/50"
      >
        <p className="flex-1 min-w-0 text-sm text-gray-200" aria-live="polite">
          {saving ? 'Saving...' : `${summary}${elsewhere}.`}
        </p>
        <Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
        <Button size="sm" onClick={onSave} disabled={saving}>
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </div>
  );
};

SettingsSaveBar.displayName = 'SettingsSaveBar';
