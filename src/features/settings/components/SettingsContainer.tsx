import React from 'react';
import { Save, AlertCircle, CheckCircle } from '../../../shared/components/ui/icons';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { Setting } from '../../../shared/types/settings';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';

interface SettingsContainerProps {
  children: React.ReactNode;
  loading: boolean;
  saving: boolean;
  error: string | null;
  success: string | null;
  activeSection?: string;
  settingsBySection?: Record<string, Setting[]>;
  onSave: () => Promise<void>;
  onSetActiveSection?: (section: string) => void;
  hideSaveButton?: boolean;
  settings: Setting[]; // All settings for search and navigation
  sectionName?: string; // Name of the current section to display
}


export const SettingsContainer: React.FC<SettingsContainerProps> = ({
  children,
  loading,
  saving,
  error,
  success,
  onSave,
  hideSaveButton = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  settings: _settings, // Reserved for future use
  sectionName = 'Server Settings'
}) => {
  const { leftOffset } = useSidebarLayout();

  if (loading) {
    return (
      <div className="min-h-screen bg-plex-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-white">{sectionName}</h1>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {[...Array(6)].map((_, i) => (
              <Card key={i} className="p-6 bg-plex-dark border-gray-700">
                <div className="h-6 bg-plex-gray rounded mb-4"></div>
                <div className="space-y-3">
                  <div className="h-4 bg-plex-gray rounded w-3/4"></div>
                  <div className="h-10 bg-plex-gray rounded"></div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-plex-black">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)', paddingBottom: '2rem' }}>
        
        {/* Header with Save Button */}
        <div className="mb-8 flex items-center justify-between">
          <h1 className="text-3xl font-bold text-white">{sectionName}</h1>
          {!hideSaveButton && (
            <Button
              onClick={onSave}
              disabled={saving}
              className="flex items-center space-x-2"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </Button>
          )}
        </div>

        {/* Global Error Message - Fixed at top */}
        {error && (
          <div
            className="fixed top-[calc(var(--app-header-offset)+3rem)] right-0 z-40 px-4 sm:px-6 lg:px-8 transition-all duration-300 ease-in-out"
            style={{ left: `${leftOffset}px` }}
          >
            <div className="max-w-7xl mx-auto">
              <Card className="p-4 bg-red-900/20 border-red-600/30 backdrop-blur-sm shadow-lg">
                <div className="flex items-center space-x-2 text-red-400">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">{error}</span>
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* Global Success Message - Fixed at top */}
        {success && (
          <div
            className="fixed top-[calc(var(--app-header-offset)+3rem)] right-0 z-40 px-4 sm:px-6 lg:px-8 transition-all duration-300 ease-in-out"
            style={{ left: `${leftOffset}px` }}
          >
            <div className="max-w-7xl mx-auto">
              <Card className="p-4 bg-green-900/20 border-green-600/30 backdrop-blur-sm shadow-lg">
                <div className="flex items-center space-x-2 text-green-400">
                  <CheckCircle className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">{success}</span>
                </div>
              </Card>
            </div>
          </div>
        )}
        
        {/* Main Content - Single section display (content replacement, not scroll) */}
        <div className="w-full">
          {children}
        </div>
      </div>
    </div>
  );
};