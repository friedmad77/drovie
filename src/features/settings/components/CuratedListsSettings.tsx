import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { SettingField } from './SettingField';
import { api } from '../../../shared/utils/api';
import { useAsyncOperation } from '../../../shared/hooks/useAsyncOperation';
import { List, RefreshCw, Clock, AlertCircle, CheckCircle, Trash2, Edit2, Plus, X, Save, Star } from '../../../shared/components/ui/icons';
import { Setting } from '../../../shared/types/settings';
import { useCapabilities } from '../../../shared/hooks/useCapabilities';
import { SetupPrompt } from '../../../shared/components/ui/SetupPrompt';
import { SETUP_PATHS } from '../../../shared/utils/setupPaths';

interface CuratedList {
  id: number;
  name: string;
  description: string;
  category: string;
  media_type: 'movie' | 'tv' | 'mixed';
  trakt_slug: string | null;
  tmdb_list_id?: number | null;
  item_count?: number;
  movie_count?: number;
  tv_count?: number;
  last_synced: string | null;
  is_active: boolean;
  sort_order: number;
  sync_interval_hours: number | null;
  next_sync_at: string | null;
}

interface TraktListSuggestion {
  name: string;
  description: string;
  slug: string;
  username: string;
  source_type: 'trakt';
  item_count: number;
  comment_count: number;
  like_count: number;
  privacy: string;
  updated_at: string;
}

interface TMDBListSuggestion {
  name: string;
  description: string;
  tmdb_list_id: number;
  source_type: 'tmdb';
  item_count: number;
  created_by: string;
}

type ListSuggestion = TraktListSuggestion | TMDBListSuggestion;

interface CuratedListsSettingsProps {
  settings: Setting[];
  onSettingChange: (key: string, value: string) => void;
}

interface EditListFormProps {
  list: CuratedList;
  onSave: (updates: Partial<CuratedList>) => void;
  onCancel: () => void;
}

// Sync interval options: null = never, 24 = daily, 168 = weekly, 720 = monthly
const SYNC_INTERVAL_OPTIONS = [
  { value: 'null', label: 'Never (Manual only)', hours: null },
  { value: '24', label: 'Daily', hours: 24 },
  { value: '168', label: 'Weekly', hours: 168 },
  { value: '720', label: 'Monthly (30 days)', hours: 720 },
];

const EditListForm: React.FC<EditListFormProps> = ({ list, onSave, onCancel }) => {
  const [formData, setFormData] = useState({
    name: list.name,
    description: list.description || '',
    category: list.category,
    media_type: list.media_type || 'movie',
    trakt_slug: list.trakt_slug || '',
    is_active: list.is_active,
    sync_interval_hours: list.sync_interval_hours
  });

  const handleSave = () => {
    const updates: Partial<CuratedList> = {};

    if (formData.name !== list.name) updates.name = formData.name;
    if (formData.description !== (list.description || '')) updates.description = formData.description;
    if (formData.category !== list.category) updates.category = formData.category;
    if (formData.media_type !== list.media_type) updates.media_type = formData.media_type;
    if (formData.trakt_slug !== (list.trakt_slug || '')) updates.trakt_slug = formData.trakt_slug || null;
    if (formData.is_active !== list.is_active) updates.is_active = formData.is_active;
    if (formData.sync_interval_hours !== list.sync_interval_hours) {
      updates.sync_interval_hours = formData.sync_interval_hours;
    }

    onSave(updates);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="font-semibold text-white">Edit List</h4>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-300 mb-2">Name</label>
          <Input
            value={formData.name}
            onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
            className="w-full"
          />
        </div>
        
        <div>
          <label className="block text-sm font-medium text-gray-300 mb-2">Category</label>
          <select
            value={formData.category}
            onChange={(e) => setFormData(prev => ({ ...prev, category: e.target.value }))}
            className="w-full px-3 py-2 bg-plex-gray border border-plex-gray-light rounded text-white focus:outline-none focus:border-plex-orange"
          >
            <option value="awards">Awards</option>
            <option value="decades">Decades</option>
            <option value="festivals">Festivals</option>
            <option value="collections">Collections</option>
            <option value="streaming">Streaming</option>
            <option value="trending">Trending</option>
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-300 mb-2">Media Type</label>
          <select
            value={formData.media_type}
            onChange={(e) => setFormData(prev => ({ ...prev, media_type: e.target.value as 'movie' | 'tv' | 'mixed' }))}
            className="w-full px-3 py-2 bg-plex-gray border border-plex-gray-light rounded text-white focus:outline-none focus:border-plex-orange"
          >
            <option value="movie">Movies</option>
            <option value="tv">TV Shows</option>
            <option value="mixed">Mixed (Movies & TV)</option>
          </select>
        </div>
        
        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-300 mb-2">Description</label>
          <Input
            value={formData.description}
            onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
            className="w-full"
          />
        </div>
        
        <div>
          <label className="block text-sm font-medium text-gray-300 mb-2">Trakt.tv Slug</label>
          <Input
            value={formData.trakt_slug}
            onChange={(e) => setFormData(prev => ({ ...prev, trakt_slug: e.target.value }))}
            placeholder="e.g., imdb-top-250"
            className="w-full"
          />
          <p className="text-xs text-gray-400 mt-1">From Trakt.tv list URL: /users/username/lists/slug-name</p>
        </div>
        
        <div className="flex items-center">
          <label className="flex items-center space-x-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={formData.is_active}
              onChange={(e) => setFormData(prev => ({ ...prev, is_active: e.target.checked }))}
              className="rounded bg-plex-gray border-plex-gray-light text-plex-orange focus:ring-plex-orange"
            />
            <span>Active (enable syncing)</span>
          </label>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-300 mb-2">Auto-Sync Interval</label>
          <select
            value={formData.sync_interval_hours === null ? 'null' : String(formData.sync_interval_hours)}
            onChange={(e) => {
              const value = e.target.value === 'null' ? null : parseInt(e.target.value);
              setFormData(prev => ({ ...prev, sync_interval_hours: value }));
            }}
            className="w-full px-3 py-2 bg-plex-gray border border-plex-gray-light rounded text-white focus:outline-none focus:border-plex-orange"
          >
            {SYNC_INTERVAL_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <p className="text-xs text-gray-400 mt-1">How often to automatically sync this list from Trakt.tv</p>
        </div>
      </div>

      <div className="flex items-center space-x-2 pt-2">
        <Button
          onClick={handleSave}
          disabled={!formData.name}
          className="bg-green-600 hover:bg-green-700"
        >
          <Save className="w-3 h-3 mr-2" />
          Save Changes
        </Button>
        <Button
          onClick={onCancel}
          className="bg-gray-600 hover:bg-gray-700"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
};

export const CuratedListsSettings: React.FC<CuratedListsSettingsProps> = ({
  settings,
  onSettingChange
}) => {
  const [lists, setLists] = useState<CuratedList[]>([]);
  const { loading, execute } = useAsyncOperation({ initialLoading: true });
  const { loading: syncingAll, execute: executeSyncAll } = useAsyncOperation();
  const { loading: testingConnection, execute: executeTestConnection } = useAsyncOperation();
  const { loading: loadingSuggestions, execute: executeFetchSuggestions } = useAsyncOperation();
  const [syncingList, setSyncingList] = useState<number | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'unknown' | 'success' | 'error'>('unknown');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [editingList, setEditingList] = useState<number | null>(null);
  const [showNewListForm, setShowNewListForm] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const traktOff = useCapabilities()?.trakt === false;
  const [suggestions, setSuggestions] = useState<ListSuggestion[]>([]);
  const [newListData, setNewListData] = useState({
    name: '',
    description: '',
    category: 'collections',
    media_type: 'movie' as 'movie' | 'tv' | 'mixed',
    trakt_slug: '',
    is_active: false
  });

  const fetchLists = useCallback(async () => {
    await execute(async () => {
      const data = await api.getLists(true); // Pass admin=true to get all lists
      setLists(data || []);
    });
  }, [execute]);

  useEffect(() => {
    fetchLists();
  }, [fetchLists]);

  const handleTestConnection = async () => {
    setConnectionStatus('unknown');
    setStatusMessage('');

    await executeTestConnection(async () => {
      const data = await api.testTraktConnection();
      if (data.connected) {
        setConnectionStatus('success');
        setStatusMessage('Trakt.tv connection successful');
      } else {
        setConnectionStatus('error');
        setStatusMessage('Trakt.tv connection failed');
      }
    });
  };

  const handleSyncAll = async () => {
    await executeSyncAll(async () => {
      await api.syncAllLists();
      await fetchLists(); // Refresh the list data
      setStatusMessage('All lists synced successfully');
      setConnectionStatus('success');
    });
  };

  const handleSyncList = async (listId: number) => {
    setSyncingList(listId);
    try {
      await api.syncList(listId);
      await fetchLists(); // Refresh the list data
      setStatusMessage('List synced successfully');
      setConnectionStatus('success');
    } catch (error) {
      setStatusMessage('Failed to sync list');
      setConnectionStatus('error');
      console.error('Sync list failed:', error);
    } finally {
      setSyncingList(null);
    }
  };

  const formatLastSynced = (dateString: string | null): string => {
    if (!dateString) return 'Never synced';
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));

    if (diffInHours < 1) return 'Just synced';
    if (diffInHours < 24) return `${diffInHours}h ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays === 1) return '1d ago';
    if (diffInDays < 7) return `${diffInDays}d ago`;
    return date.toLocaleDateString();
  };

  const formatNextSync = (dateString: string | null, intervalHours: number | null): string => {
    if (intervalHours === null) return 'Manual only';
    if (!dateString) return 'Pending';
    const date = new Date(dateString);
    const now = new Date();
    const diffInMs = date.getTime() - now.getTime();

    if (diffInMs < 0) return 'Soon';
    const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
    if (diffInHours < 1) return 'Within 1h';
    if (diffInHours < 24) return `In ${diffInHours}h`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays === 1) return 'Tomorrow';
    if (diffInDays < 7) return `In ${diffInDays}d`;
    return date.toLocaleDateString();
  };

  const getSyncIntervalLabel = (intervalHours: number | null): string => {
    const option = SYNC_INTERVAL_OPTIONS.find(opt => opt.hours === intervalHours);
    return option ? option.label : 'Unknown';
  };

  const handleCreateList = async () => {
    try {
      await api.createList({
        ...newListData,
        source_type: 'trakt'
      });
      await fetchLists();
      setShowNewListForm(false);
      setNewListData({
        name: '',
        description: '',
        category: 'collections',
        media_type: 'movie',
        trakt_slug: '',
        is_active: false
      });
      setStatusMessage('List created successfully');
      setConnectionStatus('success');
    } catch (error) {
      setStatusMessage('Failed to create list');
      setConnectionStatus('error');
      console.error('Create list failed:', error);
    }
  };

  const handleUpdateList = async (listId: number, updates: Partial<CuratedList>) => {
    try {
      await api.updateList(listId, updates);
      await fetchLists();
      setEditingList(null);
      setStatusMessage('List updated successfully');
      setConnectionStatus('success');
    } catch (error) {
      setStatusMessage('Failed to update list');
      setConnectionStatus('error');
      console.error('Update list failed:', error);
    }
  };

  const handleDeleteList = async (listId: number) => {
    if (!confirm('Are you sure you want to delete this list? This will also delete all movies in the list.')) {
      return;
    }

    try {
      await api.deleteList(listId);
      await fetchLists();
      setStatusMessage('List deleted successfully');
      setConnectionStatus('success');
    } catch (error) {
      setStatusMessage('Failed to delete list');
      setConnectionStatus('error');
      console.error('Delete list failed:', error);
    }
  };

  const fetchSuggestions = async () => {
    await executeFetchSuggestions(async () => {
      const data = await api.getPopularLists('movies');
      setSuggestions(data);
      setShowSuggestions(true);
      setStatusMessage(`Found ${data.length} popular lists from Trakt.tv`);
      setConnectionStatus('success');
    });
  };

  const handleUseSuggestion = (suggestion: TraktListSuggestion) => {
    setNewListData({
      name: suggestion.name,
      description: suggestion.description,
      category: 'collections', // Default category
      media_type: 'movie', // Default to movie
      trakt_slug: `${suggestion.username}/${suggestion.slug}`,
      is_active: true
    });
    setShowNewListForm(true);
    setShowSuggestions(false);
  };

  const enabledSetting = settings.find(s => s.key === 'curated_lists_enabled');
  const syncIntervalSetting = settings.find(s => s.key === 'curated_lists_sync_interval_hours');
  const perPageSetting = settings.find(s => s.key === 'curated_lists_per_page');

  return (
    <div className="space-y-6">
      {/* Feature Toggle */}
      <Card>
        <div className="p-6">
          <h3 className="text-lg font-semibold text-white mb-4 flex items-center">
            <List className="h-5 w-5 mr-2" />
            Curated Collections Configuration
          </h3>
          
          <div className="space-y-4">
            {enabledSetting && (
              <SettingField
                setting={enabledSetting}
                value={enabledSetting.value || ''}
                onChange={(value) => onSettingChange(enabledSetting.key, value)}
              />
            )}

            {syncIntervalSetting && (
              <SettingField
                setting={syncIntervalSetting}
                value={syncIntervalSetting.value || ''}
                onChange={(value) => onSettingChange(syncIntervalSetting.key, value)}
              />
            )}

            {perPageSetting && (
              <SettingField
                setting={perPageSetting}
                value={perPageSetting.value || ''}
                onChange={(value) => onSettingChange(perPageSetting.key, value)}
              />
            )}
          </div>
        </div>
      </Card>

      {traktOff && (
        <SetupPrompt
          title="Trakt isn't set up"
          message="Trakt lists can't sync, and popular-list suggestions won't load, until a Trakt client ID is added. TMDB lists still work."
          settingsPath={SETUP_PATHS.externalApis}
          actionLabel="Add a Trakt client ID"
        />
      )}

      {/* Trakt.tv Connection Test */}
      <Card>
        <div className="p-6">
          <h3 className="text-lg font-semibold text-white mb-4">
            Trakt.tv Connection
          </h3>
          
          <div className="flex items-center space-x-4 mb-4">
            <Button
              onClick={handleTestConnection}
              disabled={testingConnection}
              className="bg-blue-600 hover:bg-blue-700"
            >
              {testingConnection ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                  Testing...
                </>
              ) : (
                'Test Connection'
              )}
            </Button>

            {connectionStatus !== 'unknown' && (
              <div className="flex items-center">
                {connectionStatus === 'success' ? (
                  <CheckCircle className="w-5 h-5 text-green-400 mr-2" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-red-400 mr-2" />
                )}
                <span className={connectionStatus === 'success' ? 'text-green-400' : 'text-red-400'}>
                  {statusMessage}
                </span>
              </div>
            )}
          </div>

          <p className="text-sm text-gray-400">
            Test the connection to Trakt.tv API to ensure lists can be synced.
          </p>
        </div>
      </Card>

      {/* Lists Management */}
      <Card>
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-white flex items-center">
              <List className="h-5 w-5 mr-2" />
              Manage Collections ({lists.length})
            </h3>
            
            <div className="flex items-center space-x-2">
              <Button
                onClick={() => setShowNewListForm(true)}
                className="bg-blue-600 hover:bg-blue-700"
              >
                <Plus className="w-4 h-4 mr-2" />
                Add List
              </Button>
              <Button
                onClick={fetchSuggestions}
                disabled={loadingSuggestions}
                className="bg-purple-600 hover:bg-purple-700"
              >
                {loadingSuggestions ? (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                    Loading...
                  </>
                ) : (
                  <>
                    <Star className="w-4 h-4 mr-2" />
                    Browse Popular Collections
                  </>
                )}
              </Button>
              <Button
                onClick={handleSyncAll}
                disabled={syncingAll || lists.length === 0}
                className="bg-green-600 hover:bg-green-700"
              >
                {syncingAll ? (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                    Syncing All...
                  </>
                ) : (
                  'Sync All Lists'
                )}
              </Button>
            </div>
          </div>

          {/* New List Form */}
          {showNewListForm && (
            <div className="mb-6 p-4 bg-plex-gray/10 border border-plex-gray/30 rounded-lg">
              <div className="flex items-center justify-between mb-4">
                <h4 className="font-semibold text-white">Add New List</h4>
                <Button
                  onClick={() => setShowNewListForm(false)}
                  size="sm"
                  className="bg-gray-600 hover:bg-gray-700"
                >
                  <X className="w-3 h-3" />
                </Button>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Name *</label>
                  <Input
                    value={newListData.name}
                    onChange={(e) => setNewListData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="List name"
                    className="w-full"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Category *</label>
                  <select
                    value={newListData.category}
                    onChange={(e) => setNewListData(prev => ({ ...prev, category: e.target.value }))}
                    className="w-full px-3 py-2 bg-plex-gray border border-plex-gray-light rounded text-white focus:outline-none focus:border-plex-orange"
                  >
                    <option value="awards">Awards</option>
                    <option value="decades">Decades</option>
                    <option value="festivals">Festivals</option>
                    <option value="collections">Collections</option>
                    <option value="streaming">Streaming</option>
                    <option value="trending">Trending</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Media Type *</label>
                  <select
                    value={newListData.media_type}
                    onChange={(e) => setNewListData(prev => ({ ...prev, media_type: e.target.value as 'movie' | 'tv' | 'mixed' }))}
                    className="w-full px-3 py-2 bg-plex-gray border border-plex-gray-light rounded text-white focus:outline-none focus:border-plex-orange"
                  >
                    <option value="movie">Movies</option>
                    <option value="tv">TV Shows</option>
                    <option value="mixed">Mixed (Movies & TV)</option>
                  </select>
                </div>
                
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-300 mb-2">Description</label>
                  <Input
                    value={newListData.description}
                    onChange={(e) => setNewListData(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="List description"
                    className="w-full"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Trakt.tv Slug</label>
                  <Input
                    value={newListData.trakt_slug}
                    onChange={(e) => setNewListData(prev => ({ ...prev, trakt_slug: e.target.value }))}
                    placeholder="e.g., imdb-top-250"
                    className="w-full"
                  />
                  <p className="text-xs text-gray-400 mt-1">From Trakt.tv list URL: /users/username/lists/slug-name</p>
                </div>
                
                <div className="flex items-center">
                  <label className="flex items-center space-x-2 text-sm text-gray-300">
                    <input
                      type="checkbox"
                      checked={newListData.is_active}
                      onChange={(e) => setNewListData(prev => ({ ...prev, is_active: e.target.checked }))}
                      className="rounded bg-plex-gray border-plex-gray-light text-plex-orange focus:ring-plex-orange"
                    />
                    <span>Active (enable syncing)</span>
                  </label>
                </div>
              </div>
              
              <div className="flex items-center space-x-2">
                <Button
                  onClick={handleCreateList}
                  disabled={!newListData.name || !newListData.category}
                  className="bg-green-600 hover:bg-green-700"
                >
                  <Save className="w-3 h-3 mr-2" />
                  Create List
                </Button>
                <Button
                  onClick={() => {
                    setShowNewListForm(false);
                    setNewListData({
                      name: '',
                      description: '',
                      category: 'collections',
                      media_type: 'movie',
                      trakt_slug: '',
                      is_active: false
                    });
                  }}
                  className="bg-gray-600 hover:bg-gray-700"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* Popular Lists Suggestions */}
          {showSuggestions && (
            <div className="mb-6 p-4 bg-purple-900/10 border border-purple-600/30 rounded-lg">
              <div className="flex items-center justify-between mb-4">
                <h4 className="font-semibold text-white flex items-center">
                  <Star className="w-4 h-4 mr-2" />
                  Popular Lists from Trakt.tv ({suggestions.length})
                </h4>
                <Button
                  onClick={() => setShowSuggestions(false)}
                  size="sm"
                  className="bg-gray-600 hover:bg-gray-700"
                >
                  <X className="w-3 h-3" />
                </Button>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto">
                {suggestions.map((suggestion, index) => (
                  <div
                    key={index}
                    className="bg-plex-gray/20 border border-plex-gray/30 rounded-lg p-3 hover:border-purple-500/50 transition-colors"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <h5 className="font-medium text-white text-sm line-clamp-2">
                        {suggestion.name}
                      </h5>
                      <Button
                        onClick={() => handleUseSuggestion(suggestion as TraktListSuggestion)}
                        size="sm"
                        className="bg-purple-600 hover:bg-purple-700 ml-2 flex-shrink-0"
                      >
                        Use
                      </Button>
                    </div>
                    
                    {suggestion.description && (
                      <p className="text-xs text-gray-300 mb-2 line-clamp-2">
                        {suggestion.description}
                      </p>
                    )}
                    
                    <div className="flex items-center space-x-3 text-xs text-gray-400">
                      <span>{suggestion.item_count} items</span>
                      <span>•</span>
                      <span>{'like_count' in suggestion ? suggestion.like_count : 0} likes</span>
                      {('username' in suggestion) && (
                        <>
                          <span>•</span>
                          <span className="font-mono">@{suggestion.username}</span>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              
              <p className="text-xs text-gray-400 mt-4">
                Click "Use" on any list to pre-fill the form above with its information. 
                You can then modify the details and create your own version.
              </p>
            </div>
          )}

          {loading ? (
            <div className="animate-pulse space-y-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-20 bg-plex-gray/20 rounded"></div>
              ))}
            </div>
          ) : lists.length === 0 ? (
            <div className="text-center py-8">
              <List className="w-12 h-12 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-300 mb-2">No curated lists found</p>
              <p className="text-sm text-gray-400">
                Lists may need to be synced from Trakt.tv or the feature may be disabled.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {lists.map((list) => (
                <div
                  key={list.id}
                  className="bg-plex-gray/20 border border-plex-gray/30 rounded-lg p-4"
                >
                  {editingList === list.id ? (
                    <EditListForm
                      list={list}
                      onSave={(updates) => handleUpdateList(list.id, updates)}
                      onCancel={() => setEditingList(null)}
                    />
                  ) : (
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center space-x-3">
                          <h4 className="font-medium text-white">{list.name}</h4>
                          <span className="px-2 py-1 text-xs bg-plex-orange/20 text-plex-orange rounded">
                            {list.category}
                          </span>
                          {!list.is_active && (
                            <span className="px-2 py-1 text-xs bg-red-500/20 text-red-400 rounded">
                              Inactive
                            </span>
                          )}
                          {list.trakt_slug && (
                            <span className="px-2 py-1 text-xs bg-blue-500/20 text-blue-400 rounded font-mono">
                              {list.trakt_slug}
                            </span>
                          )}
                        </div>
                        
                        {list.description && (
                          <p className="text-sm text-gray-300 mt-1">{list.description}</p>
                        )}
                        
                        <div className="flex items-center flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-gray-400">
                          <span>
                            {list.media_type === 'movie' && `${list.movie_count || 0} movies`}
                            {list.media_type === 'tv' && `${list.tv_count || 0} TV shows`}
                            {list.media_type === 'mixed' && `${list.movie_count || 0} movies, ${list.tv_count || 0} TV shows`}
                          </span>
                          <span>•</span>
                          <span className="bg-plex-gray-dark px-2 py-0.5 rounded text-xs">
                            {list.media_type === 'movie' ? '🎬 Movies' :
                             list.media_type === 'tv' ? '📺 TV Shows' :
                             '🎭 Mixed'}
                          </span>
                          <span>•</span>
                          <div className="flex items-center">
                            <Clock className="w-3 h-3 mr-1" />
                            {formatLastSynced(list.last_synced)}
                          </div>
                          <span>•</span>
                          <div className="flex items-center">
                            <RefreshCw className="w-3 h-3 mr-1" />
                            <span className={list.sync_interval_hours !== null ? 'text-green-400' : 'text-gray-500'}>
                              {list.sync_interval_hours !== null ? (
                                <>
                                  {getSyncIntervalLabel(list.sync_interval_hours)}
                                  <span className="text-gray-400 ml-1">
                                    (Next: {formatNextSync(list.next_sync_at, list.sync_interval_hours)})
                                  </span>
                                </>
                              ) : (
                                'Manual only'
                              )}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2">
                        <Button
                          onClick={() => setEditingList(list.id)}
                          size="sm"
                          className="bg-gray-600 hover:bg-gray-700"
                        >
                          <Edit2 className="w-3 h-3" />
                        </Button>
                        <Button
                          onClick={() => handleSyncList(list.id)}
                          disabled={syncingList === list.id || !list.is_active || !list.trakt_slug}
                          size="sm"
                          className="bg-blue-600 hover:bg-blue-700"
                        >
                          {syncingList === list.id ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : (
                            'Sync'
                          )}
                        </Button>
                        <Button
                          onClick={() => handleDeleteList(list.id)}
                          size="sm"
                          className="bg-red-600 hover:bg-red-700"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Help Text */}
      <Card>
        <div className="p-6">
          <h3 className="text-lg font-semibold text-white mb-3">
            About Curated Collections
          </h3>
          <div className="space-y-3 text-sm text-gray-300">
            <p>
              Curated Collections feature allows users to browse collections of movies and TV shows from Trakt.tv,
              including award winners, content by decade, and streaming service originals. Lists can contain
              movies only, TV shows only, or a mix of both.
            </p>
            <p>
              Lists are automatically synced from Trakt.tv based on the configured interval. 
              You can manually sync individual lists or all lists at once.
            </p>
            <div className="bg-blue-900/20 border border-blue-600/30 rounded p-3">
              <h4 className="font-medium text-blue-400 mb-2">Configuration Required</h4>
              <p className="mb-2">
                To use this feature, you need to:
              </p>
              <ol className="list-decimal list-inside space-y-1 text-xs">
                <li>Configure your Trakt.tv API key in the 3rd Party APIs section</li>
                <li>Find valid Trakt.tv list URLs (e.g., https://trakt.tv/users/username/lists/list-name)</li>
                <li>Extract the slug from the URL (the "list-name" part)</li>
                <li>Edit each list in the database to add the trakt_slug and set is_active = true</li>
                <li>Sync the lists to populate them with movies</li>
              </ol>
            </div>
            <p className="text-xs text-gray-400">
              Currently, lists are created with null slugs and inactive status to prevent 404 errors. 
              You'll need to manually configure valid Trakt.tv list slugs for the lists you want to sync.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};