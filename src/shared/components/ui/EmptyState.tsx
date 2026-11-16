import React from 'react';
import { Link } from 'react-router-dom';

type EmptyStateAction =
  | { label: string; to: string }
  | { label: string; onClick: () => void };

interface EmptyStateProps {
  icon?: React.ComponentType<{ className?: string }>;
  /** One sentence: what's empty, in plain words. */
  message: string;
  /** What to do next. Leave out when there is genuinely nothing to do. */
  action?: EmptyStateAction;
  className?: string;
}

const BUTTON_CLASS =
  'mt-4 inline-flex items-center rounded-full bg-plex-orange px-5 py-2 text-sm font-semibold text-black hover:bg-plex-orange-light';

/**
 * The one shape for an empty section (PLX-304): an icon, one sentence and at
 * most one button saying what to do next. Never a grid of placeholders.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, message, action, className = 'py-10' }) => (
  <div className={`flex flex-col items-center justify-center text-center px-6 ${className}`} data-testid="empty-state">
    {Icon && <Icon className="h-12 w-12 text-gray-600 mb-3" />}
    <p className="text-gray-300 max-w-sm">{message}</p>
    {action && ('to' in action
      ? <Link to={action.to} className={BUTTON_CLASS}>{action.label}</Link>
      : <button type="button" onClick={action.onClick} className={BUTTON_CLASS}>{action.label}</button>)}
  </div>
);

EmptyState.displayName = 'EmptyState';
