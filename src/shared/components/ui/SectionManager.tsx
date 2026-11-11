import React, { useState, useEffect } from 'react';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { GripVertical, Eye, EyeOff, Edit2, Check, X } from './icons';
import { Input } from './Input';
import { Button } from './Button';

interface Section {
  id: string;
  title: string;
  enabled: boolean;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

interface SectionManagerProps {
  sections: Section[];
  onSectionsChange: (sections: Section[]) => void;
  onAutoSave: (sections: Section[]) => void;
  saving?: boolean;
}

const defaultSectionIcons = {
  'pending-approvals': ({ className }: { className?: string }) => (
    <svg className={className} viewBox="0 -960 960 960" fill="currentColor">
      <path d="M320-160h320v-120q0-66-47-113t-113-47q-66 0-113 47t-47 113v120Zm160-360q66 0 113-47t47-113v-120H320v120q0 66 47 113t113 47ZM160-80v-80h80v-120q0-61 28.5-114.5T348-480q-51-32-79.5-85.5T240-680v-120h-80v-80h640v80h-80v120q0 61-28.5 114.5T612-480q51 32 79.5 85.5T720-280v120h80v80H160Zm320-80Zm0-640Z"/>
    </svg>
  ),
  'user-requests': ({ className }: { className?: string }) => (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor">
      <path d="M80-40v-80h800v80H80Zm80-120v-240q-33-54-51-114.5T91-638q0-61 15.5-120T143-874q8-21 26-33.5t40-12.5q31 0 53 21t18 50l-11 91q-6 48 8.5 91t43.5 75.5q29 32.5 70 52t89 19.5q60 0 120.5 12.5T706-472q45 23 69.5 58.5T800-326v166H160Zm80-80h480v-86q0-24-12-42.5T674-398q-41-20-95-31t-99-11q-66 0-122.5-27t-96-72.5Q222-585 202-644.5T190-768q-10 30-14.5 64t-4.5 66q0 58 20.5 111.5T240-422v182Zm240-320q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47Zm0-80q33 0 56.5-23.5T560-720q0-33-23.5-56.5T480-800q-33 0-56.5 23.5T400-720q0 33 23.5 56.5T480-640ZM320-160v-37q0-67 46.5-115T480-360h160v80H480q-34 0-57 24.5T400-197v37h-80Zm160-80Zm0-480Z"/>
    </svg>
  ),
  'featured-movies': ({ className }: { className?: string }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
    </svg>
  ),
  'in-theaters': ({ className }: { className?: string }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 4V2a1 1 0 011-1h8a1 1 0 011 1v2h4a1 1 0 011 1v16a1 1 0 01-1 1H3a1 1 0 01-1-1V5a1 1 0 011-1h4z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 9l3 3 3-3" />
    </svg>
  ),
  'streaming': ({ className }: { className?: string }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  ),
  'recently-added': ({ className }: { className?: string }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h1m4 0h1m-6 4h8m-5-10V3a1 1 0 011-1h4a1 1 0 011 1v1M7 7h10l4 4.5L7 7z" />
    </svg>
  ),
  'request-stats': ({ className }: { className?: string }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  ),
};

export const SectionManager: React.FC<SectionManagerProps> = ({
  sections,
  onSectionsChange,
  onAutoSave,
  saving = false
}) => {
  const [localSections, setLocalSections] = useState<Section[]>(sections);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  useEffect(() => {
    setLocalSections(sections);
  }, [sections]);

  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return;

    const newSections = Array.from(localSections);
    const [reorderedSection] = newSections.splice(result.source.index, 1);
    newSections.splice(result.destination.index, 0, reorderedSection);

    setLocalSections(newSections);
    onSectionsChange(newSections);
    onAutoSave(newSections);
  };

  const toggleSectionEnabled = (sectionId: string) => {
    const newSections = localSections.map(section =>
      section.id === sectionId
        ? { ...section, enabled: !section.enabled }
        : section
    );
    setLocalSections(newSections);
    onSectionsChange(newSections);
    onAutoSave(newSections);
  };

  const startEditingTitle = (section: Section) => {
    setEditingSection(section.id);
    setEditingTitle(section.title);
  };

  const cancelEditingTitle = () => {
    setEditingSection(null);
    setEditingTitle('');
  };

  const saveEditingTitle = (sectionId: string) => {
    if (editingTitle.trim()) {
      const newSections = localSections.map(section =>
        section.id === sectionId
          ? { ...section, title: editingTitle.trim() }
          : section
      );
      setLocalSections(newSections);
      onSectionsChange(newSections);
      onAutoSave(newSections);
    }
    setEditingSection(null);
    setEditingTitle('');
  };

  const handleKeyPress = (e: React.KeyboardEvent, sectionId: string) => {
    if (e.key === 'Enter') {
      saveEditingTitle(sectionId);
    } else if (e.key === 'Escape') {
      cancelEditingTitle();
    }
  };

  return (
    <div>
      <div className="mb-6">
        <p className="text-sm text-gray-400">
          Drag sections to reorder them on the homepage. Click the title to edit it, and use the eye icon to show/hide sections. Changes are saved automatically.
        </p>
      </div>

      <DragDropContext onDragEnd={handleDragEnd}>
        <Droppable droppableId="sections">
          {(provided, snapshot) => (
            <div
              {...provided.droppableProps}
              ref={provided.innerRef}
              className={`space-y-3 ${snapshot.isDraggingOver ? 'bg-plex-gray/20 rounded-lg p-2' : ''} transition-colors duration-200`}
            >
              {localSections.map((section, index) => {
                const IconComponent = section.icon || defaultSectionIcons[section.id as keyof typeof defaultSectionIcons];
                
                return (
                  <Draggable key={section.id} draggableId={section.id} index={index}>
                    {(provided, snapshot) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.draggableProps}
                        className={`
                          bg-plex-gray border border-gray-600 rounded-lg p-4 transition-all duration-200
                          ${snapshot.isDragging ? 'shadow-lg scale-102 bg-plex-gray/80 border-plex-orange' : 'hover:border-gray-500'}
                          ${!section.enabled ? 'opacity-60' : ''}
                        `}
                      >
                        <div className="flex items-center space-x-4">
                          {/* Drag Handle */}
                          <div
                            {...provided.dragHandleProps}
                            className="text-gray-400 hover:text-white cursor-grab active:cursor-grabbing transition-colors"
                          >
                            <GripVertical className="h-5 w-5" />
                          </div>

                          {/* Section Icon */}
                          <div className={`${section.enabled ? 'text-plex-orange' : 'text-gray-500'} transition-colors`}>
                            {IconComponent && <IconComponent className="h-5 w-5" />}
                          </div>

                          {/* Section Title/Editor */}
                          <div className="flex-1">
                            {editingSection === section.id ? (
                              <div className="flex items-center space-x-2">
                                <Input
                                  value={editingTitle}
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  onKeyDown={(e) => handleKeyPress(e, section.id)}
                                  className="text-sm bg-plex-dark border-gray-500"
                                  autoFocus
                                />
                                <Button
                                  onClick={() => saveEditingTitle(section.id)}
                                  size="sm"
                                  className="p-1 h-8 w-8 bg-green-600 hover:bg-green-700 text-white"
                                >
                                  <Check className="h-4 w-4" />
                                </Button>
                                <Button
                                  onClick={cancelEditingTitle}
                                  variant="danger"
                                  size="sm"
                                  className="p-1 h-8 w-8"
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            ) : (
                              <div>
                                <div className="flex items-center space-x-2">
                                  <h4 className={`font-medium ${section.enabled ? 'text-white' : 'text-gray-400'} transition-colors`}>
                                    {section.title}
                                  </h4>
                                  <button
                                    onClick={() => startEditingTitle(section)}
                                    className="text-gray-400 hover:text-white transition-colors p-1"
                                  >
                                    <Edit2 className="h-4 w-4" />
                                  </button>
                                </div>
                                <p className="text-xs text-gray-500 mt-1">{section.description}</p>
                              </div>
                            )}
                          </div>

                          {/* Enable/Disable Toggle */}
                          <button
                            onClick={() => toggleSectionEnabled(section.id)}
                            className={`
                              p-2 rounded-md transition-colors
                              ${section.enabled 
                                ? 'text-green-400 hover:text-green-300 hover:bg-green-900/20' 
                                : 'text-gray-500 hover:text-gray-400 hover:bg-gray-700/20'
                              }
                            `}
                          >
                            {section.enabled ? (
                              <Eye className="h-5 w-5" />
                            ) : (
                              <EyeOff className="h-5 w-5" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </Draggable>
                );
              })}
              {provided.placeholder}
            </div>
          )}
        </Droppable>
      </DragDropContext>

      {saving && (
        <div className="mt-4 flex items-center justify-center text-sm text-gray-400">
          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-plex-orange mr-2"></div>
          <span>Saving changes...</span>
        </div>
      )}
    </div>
  );
};