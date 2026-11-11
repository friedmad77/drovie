// User Settings Page - Accessible to all authenticated users
// Focuses on user-specific settings like notifications

import React from 'react';
import { UserNotificationSettings } from '../components/UserNotificationSettings';

export const UserSettingsPage: React.FC = () => {
  return (
    <div
      className="min-h-screen bg-plex-black text-white px-2 sm:px-4 pb-32 sm:pb-24 lg:pb-8"
      style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}
    >
      <UserNotificationSettings />
    </div>
  );
};