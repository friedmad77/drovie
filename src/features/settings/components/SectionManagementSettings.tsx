import React, { useState, useEffect } from 'react';
import { ToggleLeft, GripVertical, Edit2, Check, X, Settings, List, TrendingUp, Film, BarChart3, PlayCircle, Download, Pin, TvGen, Users, Sparkles } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { SettingsSectionProps } from '../../../shared/types/settings';

interface SectionManagementSettingsProps extends SettingsSectionProps {
  formData?: Record<string, string>;
}

interface HomepageSection {
  id: string;
  title: string;
  enabled: boolean;
  order: number;
  pageType?: 'homepage' | 'discover';
}

// Module-level cache persists across React remounts to prevent
// re-fetch from overwriting optimistic state after a save
let sectionsCache: HomepageSection[] | null = null;
let lastSaveTime = 0;
const SAVE_COOLDOWN_MS = 5000;

export const SectionManagementSettings: React.FC<SectionManagementSettingsProps> = ({
  loading,
  error,
  success
}) => {
  const [sections, setSections] = useState<HomepageSection[]>(sectionsCache || []);
  const [draggedItem, setDraggedItem] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState<string>('');
  const [dragOverItem, setDragOverItem] = useState<string | null>(null);
  const [sectionConfigLoading, setSectionConfigLoading] = useState(false);

  // Fetch section configuration from dedicated endpoint
  const fetchSectionConfig = async () => {
    try {
      setSectionConfigLoading(true);
      const response = await fetch('/api/settings/sections', {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
        },
      });

      if (response.ok) {
        const config = await response.json();
        const { sectionOrder, sectionTitles, sectionEnabled, pageTypes } = config;

        // Create sections from API response
        const sectionList: HomepageSection[] = sectionOrder.map((sectionId: string, index: number) => ({
          id: sectionId,
          title: sectionTitles[sectionId] || sectionId.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
          enabled: sectionEnabled[sectionId] ?? true,
          order: index,
          pageType: pageTypes?.[sectionId] || (sectionId.startsWith('pinned-list-') ? 'discover' : 'homepage')
        }));

        sectionsCache = sectionList;
        setSections(sectionList);
      } else {
        console.error('Failed to fetch section configuration');
      }
    } catch (err) {
      console.error('Error fetching section configuration:', err);
    } finally {
      setSectionConfigLoading(false);
    }
  };

  // Update section configuration via API
  const updateSectionConfig = async (currentSections?: HomepageSection[]) => {
    try {
      const sectionsToUse = currentSections || sections;
      const sectionOrder = sectionsToUse.map(s => s.id);
      const sectionTitles = sectionsToUse.reduce((acc, s) => {
        acc[s.id] = s.title;
        return acc;
      }, {} as Record<string, string>);
      const sectionEnabled = sectionsToUse.reduce((acc, s) => {
        acc[s.id] = s.enabled;
        return acc;
      }, {} as Record<string, boolean>);

      // Update cache immediately so remounts use the new state
      sectionsCache = sectionsToUse;
      lastSaveTime = Date.now();

      const response = await fetch('/api/settings/sections', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
        },
        body: JSON.stringify({
          sectionOrder,
          sectionTitles,
          sectionEnabled
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('Failed to update section configuration:', response.status, errorText);
        // Revert cache and fetch server state on failure
        sectionsCache = null;
        lastSaveTime = 0;
        fetchSectionConfig();
      } else {
        await response.json();
        // Trigger a refresh of the main section config used by homepage
        localStorage.setItem('sectionConfig_forceRefresh', 'true');
        window.dispatchEvent(new CustomEvent('sectionConfig:refresh'));
      }
    } catch (err) {
      console.error('Error updating section configuration:', err);
    }
  };

  // Initialize sections on mount — skip fetch if we saved recently
  // (component may remount after save due to parent re-render)
  useEffect(() => {
    if (sectionsCache && Date.now() - lastSaveTime < SAVE_COOLDOWN_MS) {
      setSections(sectionsCache);
      return;
    }
    fetchSectionConfig();
  }, []);

  const handleSectionToggle = async (sectionId: string, enabled: boolean) => {
    // Update section in state immediately for UI feedback
    const updatedSections = sections.map(section => 
      section.id === sectionId ? { ...section, enabled } : section
    );
    setSections(updatedSections);

    // Update via sections API with the current data
    await updateSectionConfig(updatedSections);
  };

  const handleTitleEdit = async (sectionId: string, newTitle: string) => {
    // Update section in state immediately for UI feedback
    const updatedSections = sections.map(section => 
      section.id === sectionId ? { ...section, title: newTitle } : section
    );
    setSections(updatedSections);
    
    setEditingTitle(null);
    setEditingValue('');
    
    // Update via sections API with the current data
    await updateSectionConfig(updatedSections);
  };

  const handleTitleEditStart = (sectionId: string, currentTitle: string) => {
    setEditingTitle(sectionId);
    setEditingValue(currentTitle);
  };

  const handleTitleEditCancel = () => {
    setEditingTitle(null);
    setEditingValue('');
  };

  const handleDragStart = (e: React.DragEvent, sectionId: string) => {
    setDraggedItem(sectionId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnter = (e: React.DragEvent, targetSectionId: string) => {
    e.preventDefault();
    if (!draggedItem || draggedItem === targetSectionId) return;
    
    setDragOverItem(targetSectionId);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Only clear drag over if we're actually leaving the container
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const y = e.clientY;
    
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      setDragOverItem(null);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = async (e: React.DragEvent, targetSectionId: string) => {
    e.preventDefault();
    
    if (!draggedItem || draggedItem === targetSectionId) {
      resetDragState();
      return;
    }

    // Create new sections array with reordered items
    const newSections = [...sections];
    const draggedIndex = newSections.findIndex(s => s.id === draggedItem);
    const targetIndex = newSections.findIndex(s => s.id === targetSectionId);
    
    if (draggedIndex === -1 || targetIndex === -1) {
      resetDragState();
      return;
    }

    // Remove dragged item and insert at target position
    const [draggedSection] = newSections.splice(draggedIndex, 1);
    newSections.splice(targetIndex, 0, draggedSection);
    
    // Update order values
    newSections.forEach((section, index) => {
      section.order = index;
    });
    
    setSections(newSections);
    
    resetDragState();
    
    // Update via sections API with the reordered data
    await updateSectionConfig(newSections);
  };

  const resetDragState = () => {
    setDraggedItem(null);
    setDragOverItem(null);
  };

  const handleDragEnd = () => {
    resetDragState();
  };

  const getSectionIcon = (sectionId: string) => {
    // Handle pinned list sections
    if (sectionId.startsWith('pinned-list-')) {
      return <Pin className="h-5 w-5 text-plex-orange" />;
    }

    switch (sectionId) {
      case 'pending-approvals':
        return <Settings className="h-5 w-5 text-orange-400" />;
      case 'ready-for-download':
        return <Download className="h-5 w-5 text-green-400" />;
      case 'user-requests':
        return <List className="h-5 w-5 text-blue-400" />;
      case 'for-you':
        return <Sparkles className="h-5 w-5 text-plex-orange" />;
      case 'streaming-movies':
        return <BarChart3 className="h-5 w-5 text-green-400" />;
      case 'streaming-tv':
        return <PlayCircle className="h-5 w-5 text-teal-400" />;
      case 'featured-movies':
        return <TrendingUp className="h-5 w-5 text-yellow-400" />;
      case 'featured-tv':
        return <TvGen className="h-5 w-5 text-indigo-400" />;
      case 'popular-people':
        return <Users className="h-5 w-5 text-plex-orange" />;
      case 'in-theaters':
        return <Film className="h-5 w-5 text-red-400" />;
      case 'recently-added-movies':
        return <PlayCircle className="h-5 w-5 text-purple-400" />;
      case 'recently-added-tv':
        return <PlayCircle className="h-5 w-5 text-pink-400" />;
      case 'request-stats':
        return <BarChart3 className="h-5 w-5 text-cyan-400" />;
      case 'curated-lists-promo':
        return <List className="h-5 w-5 text-amber-400" />;
      default:
        return <Settings className="h-5 w-5 text-gray-400" />;
    }
  };

  return (
    <SettingsSection
      id="section_management"
      title="Section Management"
      icon={<ToggleLeft className="h-6 w-6 text-blue-400" />}
      description="Manage sections for both the Homepage and Discover pages"
      error={error}
      success={success}
      loading={loading || sectionConfigLoading}
    >
      <div className="space-y-6">
        {/* Section List */}
        <div className="space-y-3">
          <h4 className="text-sm font-medium text-white mb-3">All Sections</h4>
          
          {sections.map((section) => (
            <div key={section.id}>
              {/* Drop indicator above */}
              {dragOverItem === section.id && draggedItem !== section.id && (
                <div className="h-1 bg-blue-500 rounded-full mb-2 animate-pulse" />
              )}
              
              <div
                draggable
                onDragStart={(e) => handleDragStart(e, section.id)}
                onDragEnter={(e) => handleDragEnter(e, section.id)}
                onDragLeave={handleDragLeave}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, section.id)}
                onDragEnd={handleDragEnd}
                className={`group flex items-center justify-between p-4 bg-plex-gray/30 border rounded-lg cursor-move transition-all duration-200 ${
                  draggedItem === section.id 
                    ? 'opacity-30 scale-95 border-blue-500/50' 
                    : dragOverItem === section.id
                      ? 'border-blue-500 bg-blue-900/20 transform scale-105'
                      : 'border-plex-gray-light hover:bg-plex-gray/50'
                }`}
              >
              {/* Drag Handle and Section Icon */}
              <div className="flex items-center space-x-3">
                <GripVertical className="h-5 w-5 text-gray-400" />
                {getSectionIcon(section.id)}
                
                {/* Section Title */}
                <div className="flex items-center space-x-2">
                  {editingTitle === section.id ? (
                    <div className="flex items-center space-x-2">
                      <input
                        type="text"
                        value={editingValue}
                        onChange={(e) => setEditingValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            handleTitleEdit(section.id, editingValue);
                          } else if (e.key === 'Escape') {
                            handleTitleEditCancel();
                          }
                        }}
                        className="px-2 py-1 text-sm bg-plex-dark border border-gray-600 rounded text-white focus:outline-none focus:border-blue-500"
                        autoFocus
                      />
                      <button
                        onClick={() => handleTitleEdit(section.id, editingValue)}
                        className="p-1 text-green-400 hover:text-green-300"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        onClick={handleTitleEditCancel}
                        className="p-1 text-red-400 hover:text-red-300"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col">
                      <div className="flex items-center space-x-2">
                        <span className="text-white font-medium">{section.title}</span>
                        <button
                          onClick={() => handleTitleEditStart(section.id, section.title)}
                          className="p-1 text-gray-400 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="flex items-center space-x-2 mt-0.5">
                        <span className="text-xs text-gray-400">ID: {section.id}</span>
                        {/* Page type badge */}
                        {section.pageType === 'homepage' ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-900/40 text-blue-300 border border-blue-700/50">
                            Homepage
                          </span>
                        ) : (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-900/40 text-purple-300 border border-purple-700/50">
                            Discover
                          </span>
                        )}
                        {/* Pinned list indicator */}
                        {section.id.startsWith('pinned-list-') && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-plex-orange/20 text-plex-orange border border-plex-orange/50">
                            Pinned List
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Section Controls */}
              <div className="flex items-center space-x-4">
                {/* Enable/Disable Toggle */}
                <div className="flex items-center">
                  {/* Check if section can be toggled */}
                  {['pending-approvals', 'ready-for-download', 'user-requests'].includes(section.id) ? (
                    <span className="text-xs text-gray-400 px-2 py-1 bg-gray-800 rounded">
                      Always On
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSectionToggle(section.id, !section.enabled)}
                      disabled={loading || sectionConfigLoading}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                        section.enabled ? 'bg-blue-600' : 'bg-gray-600'
                      } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          section.enabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  )}
                </div>
              </div>
              </div>
            </div>
          ))}
        </div>

        {/* Instructions */}
        <div className="p-4 bg-blue-900/20 border border-blue-600/30 rounded-lg">
          <h4 className="text-sm font-medium text-blue-300 mb-2">Section Management Guide</h4>
          <ul className="text-xs text-blue-200 space-y-1">
            <li>• Drag and drop sections to reorder them</li>
            <li>• Click the edit icon next to section titles to rename them</li>
            <li>• Use the toggle switch to enable or disable sections</li>
            <li>• Section order changes are applied immediately</li>
            <li>• <span className="text-blue-300">Homepage</span> sections appear on the main request page</li>
            <li>• <span className="text-purple-300">Discover</span> sections appear on the discover page</li>
            <li>• <span className="text-plex-orange">Pinned Collections</span> are curated collections pinned from the collection detail page</li>
          </ul>
        </div>
      </div>
    </SettingsSection>
  );
};