import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../features/authentication/AuthContext';
import { Settings } from './icons';


interface SetupPromptProps {
  /** Short heading, e.g. "Torrent search isn't set up". */
  title: string;
  /** What the person loses, in a sentence. */
  message: string;
  /** Settings route for the admin's button. */
  settingsPath: string;
  /** Button text for admins, e.g. "Set up Jackett". */
  actionLabel: string;
  /** Runs before navigating, e.g. to close the modal the prompt sits in. */
  onNavigate?: () => void;
  className?: string;
}

/**
 * Shown in place of a feature that can't work because an integration isn't
 * set up. Admins get a button to the right Settings section; everyone else is
 * told who can fix it, rather than seeing a result that was never computed.
 */
export const SetupPrompt: React.FC<SetupPromptProps> = ({
  title,
  message,
  settingsPath,
  actionLabel,
  onNavigate,
  className = '',
}) => {
  const { user } = useAuth();
  const isAdmin = !!user?.isAdmin;

  return (
    <div
      role="note"
      className={`bg-white/10 border border-white/20 rounded-xl p-4 backdrop-blur-sm ${className}`}
    >
      <div className="flex items-start gap-3">
        <Settings className="h-5 w-5 text-gray-400 mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <h3 className="font-medium text-gray-200 mb-1">{title}</h3>
          <p className="text-gray-400 text-sm">
            {message}
            {!isAdmin && ' Your server admin can turn it on.'}
          </p>
          {isAdmin && (
            <Link
              to={settingsPath}
              onClick={onNavigate}
              className="inline-flex items-center mt-3 px-3 py-1.5 rounded-lg text-sm font-medium bg-plex-orange/15 text-plex-orange border border-plex-orange/30 hover:bg-plex-orange/25"
            >
              {actionLabel}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};

SetupPrompt.displayName = 'SetupPrompt';
