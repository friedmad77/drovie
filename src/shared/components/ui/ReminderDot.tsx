import React from 'react';

interface ReminderDotProps {
  /** Spoken by screen readers, e.g. "Setup step skipped". */
  label?: string;
  className?: string;
}

/** A small orange dot marking a setup step the owner skipped. */
export const ReminderDot: React.FC<ReminderDotProps> = ({ label = 'Needs setup', className = '' }) => (
  <span
    role="status"
    aria-label={label}
    title={label}
    className={`inline-block w-2 h-2 rounded-full bg-plex-orange ring-2 ring-plex-dark ${className}`}
  />
);

ReminderDot.displayName = 'ReminderDot';

export default ReminderDot;
