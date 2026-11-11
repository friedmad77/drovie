import React from 'react';
import { Film, Play, Settings, Mail, Shield } from '../../../shared/components/ui/icons';
import { Category } from '../config/categories';
import { getCategorySettingsCount } from '../utils/settingsGrouping';
import { Setting } from '../../../shared/types/settings';

interface SettingsCategorySectionProps {
  category: Category;
  settings: Setting[];
  children: React.ReactNode;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
}

/**
 * Wrapper component for category grouping with sticky headers
 * Used to visually group sections within a category
 */
export const SettingsCategorySection: React.FC<SettingsCategorySectionProps> = ({
  category,
  settings,
  children,
  isExpanded = true,
  onToggleExpand
}) => {
  const settingsCount = getCategorySettingsCount(settings, category.id);
  const getCategoryIcon = () => {
    switch (category.id) {
      case 'media_content':
        return <Film className="h-5 w-5" />;
      case 'integrations':
        return <Play className="h-5 w-5" />;
      case 'workflow_automation':
        return <Settings className="h-5 w-5" />;
      case 'notifications':
        return <Mail className="h-5 w-5" />;
      case 'security_system':
        return <Shield className="h-5 w-5" />;
      default:
        return <Settings className="h-5 w-5" />;
    }
  };

  const colorClasses = {
    blue: {
      bg: 'bg-blue-500/10',
      border: 'border-blue-500/30',
      text: 'text-blue-400',
      iconBg: 'bg-blue-500/20'
    },
    orange: {
      bg: 'bg-orange-500/10',
      border: 'border-orange-500/30',
      text: 'text-orange-400',
      iconBg: 'bg-orange-500/20'
    },
    purple: {
      bg: 'bg-purple-500/10',
      border: 'border-purple-500/30',
      text: 'text-purple-400',
      iconBg: 'bg-purple-500/20'
    },
    green: {
      bg: 'bg-green-500/10',
      border: 'border-green-500/30',
      text: 'text-green-400',
      iconBg: 'bg-green-500/20'
    },
    red: {
      bg: 'bg-red-500/10',
      border: 'border-red-500/30',
      text: 'text-red-400',
      iconBg: 'bg-red-500/20'
    }
  };

  const colorClass = colorClasses[category.color as keyof typeof colorClasses] || colorClasses.blue;

  return (
    <div className="mb-8">
      {/* Sticky Category Header */}
      <div className={`sticky top-[var(--app-header-offset)] z-20 bg-plex-black/95 backdrop-blur-sm -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-4 mb-6 border-b ${colorClass.border}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className={`p-2 rounded-lg ${colorClass.iconBg} ${colorClass.text}`}>
              {getCategoryIcon()}
            </div>
            <div>
              <h2 className="text-xl font-semibold text-white">{category.name}</h2>
              <p className="text-sm text-gray-400 mt-0.5">{category.description}</p>
            </div>
            {settingsCount > 0 && (
              <span className={`px-2 py-1 text-xs font-medium rounded-full ${colorClass.bg} ${colorClass.text}`}>
                {settingsCount} {settingsCount === 1 ? 'setting' : 'settings'}
              </span>
            )}
          </div>
          {onToggleExpand && (
            <button
              onClick={onToggleExpand}
              className="text-gray-400 hover:text-white transition-colors"
              aria-label={isExpanded ? 'Collapse category' : 'Expand category'}
            >
              <svg
                className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Category Content */}
      {isExpanded && (
        <div className="space-y-6">
          {children}
        </div>
      )}
    </div>
  );
};
