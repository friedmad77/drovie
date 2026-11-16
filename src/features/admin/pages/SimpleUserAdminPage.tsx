import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../authentication/AuthContext';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { Users, Shield, Trash2, ChevronDown, ChevronRight, RefreshCw, Plus, CheckCircle, Clock, SlidersHorizontal, Search, Eye, ArrowUp, ArrowDown, Sparkles } from '../../../shared/components/ui/icons';
import { regenerateUserTasteProfileForAdmin } from '../../personalization/services/tasteApi';
import type { Setting } from '../../../shared/types/settings';
import { sectionPath } from '../../settings/config/categories';
import { autoApproveEffect } from '../utils/autoApproveEffect';
import { UserRequestLimits } from '../components/UserRequestLimits';
import { UserContentRating } from '../components/UserContentRating';

interface PlexUser {
  id: number;
  username: string;
  title: string;
  name?: string;
  email?: string;
  thumb?: string;
  admin: boolean;
  guest: boolean;
  restricted: boolean;
  isAppUser: boolean;
  isAppAdmin: boolean;
}

interface AppUser {
  id: number;
  plex_id: number;
  username: string;
  title?: string;
  email?: string;
  thumb?: string;
  is_admin: boolean;
  auto_approve_movies?: boolean;
  auto_approve_tv?: boolean;
  request_limit_movies?: number | null;
  request_limit_tv?: number | null;
  max_content_rating?: string | null;
  last_login?: string;
  created_at: string;
}

interface UserAvatarProps {
  thumb?: string;
  title: string;
  size?: 'sm' | 'md';
}

interface AuditLogEntry {
  id: string;
  user_id?: number;
  username?: string;
  event_type: string;
  event_category: string;
  event_data: Record<string, unknown>;
  ip_address?: string;
  user_agent?: string;
  session_id?: string;
  created_at: string;
}

interface AuditLogStats {
  totalEvents: number;
  eventsByType: Record<string, number>;
  eventsByCategory: Record<string, number>;
  topUsers: Array<{ username: string; count: number }>;
  recentActivity: number;
}

const UserAvatar: React.FC<UserAvatarProps> = ({ thumb, title, size = 'md' }) => {
  const [imageError, setImageError] = useState(false);
  const sizeClasses = size === 'sm' ? 'w-8 h-8' : 'w-12 h-12';
  
  return (
    <>
      {thumb && !imageError ? (
        <img
          src={thumb}
          alt={title}
          className={`${sizeClasses} rounded-full object-cover`}
          onError={() => setImageError(true)}
        />
      ) : (
        <div className={`${sizeClasses} rounded-full bg-gray-600 flex items-center justify-center`}>
          <span className="text-white font-medium">
            {title.charAt(0).toUpperCase()}
          </span>
        </div>
      )}
    </>
  );
};

export const SimpleUserAdminPage: React.FC = () => {
  const { user } = useAuth();
  const [plexUsers, setPlexUsers] = useState<PlexUser[]>([]);
  const [appUsers, setAppUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingUser, setUpdatingUser] = useState<number | null>(null);
  const [regeneratingTasteUserId, setRegeneratingTasteUserId] = useState<number | null>(null);
  const [tasteRegenSuccessUserId, setTasteRegenSuccessUserId] = useState<number | null>(null);
  const tasteRegenSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showNonAppUsers, setShowNonAppUsers] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  
  // Audit logs state
  const [showAuditLogs, setShowAuditLogs] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [auditStats, setAuditStats] = useState<AuditLogStats | null>(null);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(0);
  const [auditFilters, setAuditFilters] = useState({
    event_type: '',
    category: '',
    username: '',
    search: ''
  });
  const [auditSort, setAuditSort] = useState({
    column: 'created_at',
    direction: 'desc' as 'asc' | 'desc'
  });

  // Settings decide whether the auto-approve toggles do anything (PLX-250).
  // Unknown (null) leaves them enabled.
  const [settings, setSettings] = useState<Setting[] | null>(null);
  useEffect(() => {
    if (!user?.isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/settings', {
          headers: { 'Authorization': `Bearer ${localStorage.getItem('authToken')}` },
        });
        if (!response.ok) return;
        const data: unknown = await response.json();
        if (!cancelled && Array.isArray(data)) setSettings(data as Setting[]);
      } catch {
        /* toggles stay enabled */
      }
    })();
    return () => { cancelled = true; };
  }, [user?.isAdmin]);
  const autoApprove = settings
    ? { movies: autoApproveEffect(settings, 'movies'), tv: autoApproveEffect(settings, 'tv') }
    : null;
  // Weekly request limit defaults (General › Requests), shown as placeholders.
  const limitDefaults = settings
    ? {
        movies: Number(settings.find(s => s.key === 'request_limit_movies_weekly')?.value) || null,
        tv: Number(settings.find(s => s.key === 'request_limit_tv_weekly')?.value) || null,
      }
    : null;
  const setRequestLimit = (userId: number, field: 'movies' | 'tv', value: number | null) => {
    const column = field === 'movies' ? 'request_limit_movies' : 'request_limit_tv';
    setAppUsers(prev => prev.map(u => (u.id === userId ? { ...u, [column]: value } : u)));
  };
  const setContentRating = (userId: number, value: string | null) => {
    setAppUsers(prev => prev.map(u => (u.id === userId ? { ...u, max_content_rating: value } : u)));
  };

  const fetchData = useCallback(async () => {
    if (!user?.isAdmin) return;
    
    try {
      setLoading(true);
      setError(null);
      const authToken = localStorage.getItem('authToken');
      
      if (!authToken) {
        throw new Error('No authentication token found. Please log in again.');
      }
      
      // Fetch both APIs in parallel
      const [plexResponse, appResponse] = await Promise.all([
        fetch('/api/users/plex-users', {
          headers: {
            'Authorization': `Bearer ${authToken}`,
            'Content-Type': 'application/json'
          }
        }),
        fetch('/api/users', {
          headers: {
            'Authorization': `Bearer ${authToken}`,
            'Content-Type': 'application/json'
          }
        })
      ]);

      if (!plexResponse.ok) {
        const errorData = await plexResponse.json().catch(() => ({}));
        throw new Error(`Failed to fetch Plex users: ${plexResponse.status} - ${errorData.error || plexResponse.statusText}`);
      }

      if (!appResponse.ok) {
        const errorData = await appResponse.json().catch(() => ({}));
        throw new Error(`Failed to fetch app users: ${appResponse.status} - ${errorData.error || appResponse.statusText}`);
      }

      const [plexData, appData] = await Promise.all([
        plexResponse.json(),
        appResponse.json()
      ]);

      setPlexUsers(plexData);
      setAppUsers(appData);
    } catch (err) {
      console.error('Fetch error:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch users');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.isAdmin]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const refreshData = async () => {
    setRefreshing(true);
    await fetchData();
  };

  const fetchAuditLogs = useCallback(async (resetPage = false) => {
    if (!user?.isAdmin || !showAuditLogs) return;
    
    try {
      setAuditLogsLoading(true);
      const authToken = localStorage.getItem('authToken');
      
      if (!authToken) {
        throw new Error('No authentication token found');
      }
      
      const currentPage = resetPage ? 1 : auditPage;
      const params = new URLSearchParams({
        page: currentPage.toString(),
        limit: '25'
      });
      
      // Add filters if they exist
      Object.entries(auditFilters).forEach(([key, value]) => {
        if (value) {
          params.append(key, value);
        }
      });
      
      // Add sorting
      params.append('sort_by', auditSort.column);
      params.append('sort_order', auditSort.direction.toUpperCase());
      
      const response = await fetch(`/api/audit?${params}`, {
        headers: {
          'Authorization': `Bearer ${authToken}`,
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch audit logs: ${response.statusText}`);
      }

      const data = await response.json();
      setAuditLogs(data.logs);
      setAuditTotalPages(data.totalPages);
      if (resetPage) setAuditPage(1);
    } catch (err) {
      console.error('Error fetching audit logs:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch audit logs');
    } finally {
      setAuditLogsLoading(false);
    }
  }, [user?.isAdmin, showAuditLogs, auditPage, auditFilters, auditSort]);

  const fetchAuditStats = useCallback(async () => {
    if (!user?.isAdmin || !showAuditLogs) return;
    
    try {
      const authToken = localStorage.getItem('authToken');
      
      const response = await fetch('/api/audit/stats?days=30', {
        headers: {
          'Authorization': `Bearer ${authToken}`,
          'Content-Type': 'application/json'
        }
      });

      if (response.ok) {
        const stats = await response.json();
        setAuditStats(stats);
      }
    } catch (err) {
      console.error('Error fetching audit stats:', err);
    }
  }, [user?.isAdmin, showAuditLogs]);

  useEffect(() => {
    if (showAuditLogs) {
      fetchAuditLogs();
      fetchAuditStats();
    }
  }, [showAuditLogs, fetchAuditLogs, fetchAuditStats]);

  // Handle audit page changes
  useEffect(() => {
    if (showAuditLogs && auditPage > 1) {
      fetchAuditLogs();
    }
  }, [auditPage, showAuditLogs, fetchAuditLogs]);

  const handleSort = (column: string) => {
    setAuditSort(prev => ({
      column,
      direction: prev.column === column && prev.direction === 'desc' ? 'asc' : 'desc'
    }));
    setAuditPage(1); // Reset to first page when sorting
  };

  const SortableHeader: React.FC<{ column: string; children: React.ReactNode }> = ({ column, children }) => {
    const isSorted = auditSort.column === column;
    const isAsc = auditSort.direction === 'asc';
    
    return (
      <th 
        className="text-left text-gray-300 py-3 px-2 cursor-pointer hover:text-white transition-colors select-none"
        onClick={() => handleSort(column)}
      >
        <div className="flex items-center space-x-1">
          <span>{children}</span>
          <div className="flex flex-col">
            <ArrowUp 
              className={`h-3 w-3 ${isSorted && isAsc ? 'text-purple-400' : 'text-gray-600'}`} 
            />
            <ArrowDown 
              className={`h-3 w-3 -mt-1 ${isSorted && !isAsc ? 'text-purple-400' : 'text-gray-600'}`} 
            />
          </div>
        </div>
      </th>
    );
  };

  const createAppUser = async (plexUser: PlexUser) => {
    try {
      setUpdatingUser(plexUser.id);
      const authToken = localStorage.getItem('authToken');
      
      const response = await fetch('/api/users/create-from-plex', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${authToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          plexId: plexUser.id,
          username: plexUser.username,
          title: plexUser.title,
          email: plexUser.email,
          thumb: plexUser.thumb
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to create user');
      }

      // Refresh data after successful creation
      await fetchData();
    } catch (err) {
      console.error('Error creating user:', err);
      setError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setUpdatingUser(null);
    }
  };

  // Auto-approve matters while Radarr or Sonarr is "Download with" (requests
  // skip the approval queue), or with put.io when auto-pick is set to
  // auto-approved users. Admins are always auto-approved.
  const setAutoApprove = async (userId: number, field: 'movies' | 'tv', value: boolean) => {
    const column = field === 'movies' ? 'auto_approve_movies' : 'auto_approve_tv';
    setAppUsers(prev => prev.map(u => (u.id === userId ? { ...u, [column]: value } : u)));
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/users/${userId}/auto-approve`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ [field]: value }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to update auto-approve');
      }
    } catch (err) {
      setAppUsers(prev => prev.map(u => (u.id === userId ? { ...u, [column]: !value } : u)));
      setError(err instanceof Error ? err.message : 'Failed to update auto-approve');
    }
  };

  const deleteAppUser = async (userId: number) => {
    if (!confirm('Are you sure you want to delete this user? This action cannot be undone.')) {
      return;
    }

    try {
      setUpdatingUser(userId);
      const authToken = localStorage.getItem('authToken');
      
      const response = await fetch(`/api/users/${userId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${authToken}`,
        }
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to delete user');
      }

      // Refresh data after successful deletion
      await fetchData();
    } catch (err) {
      console.error('Error deleting user:', err);
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    } finally {
      setUpdatingUser(null);
    }
  };

  // Clear any pending success-flash timer on unmount so it can't fire a
  // setState on a torn-down component.
  useEffect(() => {
    return () => {
      if (tasteRegenSuccessTimerRef.current) {
        clearTimeout(tasteRegenSuccessTimerRef.current);
      }
    };
  }, []);

  const regenerateUserTasteProfile = async (userId: number, username: string) => {
    if (!confirm(`Force-regenerate ${username}'s taste portrait now? This calls the Anthropic API and may take a few seconds.`)) {
      return;
    }

    try {
      setRegeneratingTasteUserId(userId);
      await regenerateUserTasteProfileForAdmin(userId);
      setTasteRegenSuccessUserId(userId);
      if (tasteRegenSuccessTimerRef.current) {
        clearTimeout(tasteRegenSuccessTimerRef.current);
      }
      tasteRegenSuccessTimerRef.current = setTimeout(() => {
        setTasteRegenSuccessUserId(prev => (prev === userId ? null : prev));
        tasteRegenSuccessTimerRef.current = null;
      }, 2500);
    } catch (err) {
      console.error('Error regenerating taste profile:', err);
      setError(err instanceof Error ? err.message : 'Failed to regenerate taste profile');
    } finally {
      setRegeneratingTasteUserId(null);
    }
  };

  const handleFilterChange = (key: string, value: string) => {
    setAuditFilters(prev => ({ ...prev, [key]: value }));
  };

  const applyFilters = () => {
    fetchAuditLogs(true);
  };

  const clearFilters = () => {
    setAuditFilters({
      event_type: '',
      category: '',
      username: '',
      search: ''
    });
    setTimeout(() => fetchAuditLogs(true), 0);
  };

  const formatEventType = (eventType: string): string => {
    return eventType.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const formatEventData = (eventData: Record<string, unknown>): string => {
    if (!eventData) return '';
    
    try {
      // Extract meaningful info based on event type
      if (eventData.search_query) {
        return `Query: "${eventData.search_query}"`;
      }
      if (eventData.movie_title) {
        return `Movie: "${eventData.movie_title}"${eventData.movie_year ? ` (${eventData.movie_year})` : ''}`;
      }
      if (eventData.list_name) {
        return `List: "${eventData.list_name}"`;
      }
      if (eventData.setting_type) {
        return `Setting: ${eventData.setting_type}`;
      }
      if (eventData.notification_type) {
        return `Type: ${eventData.notification_type}`;
      }
      if (eventData.login_method) {
        return `Method: ${eventData.login_method}`;
      }
      
      // Fallback to JSON string for complex data
      const str = JSON.stringify(eventData);
      return str.length > 100 ? `${str.substring(0, 100)}...` : str;
    } catch {
      return 'Invalid data';
    }
  };

  if (!user?.isAdmin) {
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <Card className="p-8 text-center bg-plex-dark border-red-600">
          <Shield className="h-12 w-12 text-red-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
          <p className="text-gray-300">You need administrator privileges to access this page.</p>
        </Card>
      </div>
    );
  }

  if (loading && !refreshing) {
    return (
      <div className="min-h-screen bg-plex-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-white mb-2">User Administration</h1>
            <p className="text-gray-300">Manage users and permissions</p>
          </div>
          <Card className="p-8 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4"></div>
            <p className="text-gray-300">Loading users...</p>
          </Card>
        </div>
      </div>
    );
  }

  const nonAppUsers = plexUsers.filter(plexUser => {
    const correspondingAppUser = appUsers.find(appUser => 
      appUser.plex_id === plexUser.id ||
      appUser.username === plexUser.username ||
      appUser.username === plexUser.name ||
      appUser.username === plexUser.title ||
      appUser.email === plexUser.email
    );
    return !correspondingAppUser;
  });

  return (
    <div className="min-h-screen bg-plex-black">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pt-24">
        <div className="mb-8">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold text-white mb-2 flex items-center">
                <Users className="h-8 w-8 text-plex-orange mr-3" />
                User Administration
              </h1>
              <p className="text-gray-300">Manage users and permissions</p>
            </div>
            <Button
              onClick={refreshData}
              disabled={refreshing}
              variant="secondary"
              className="flex items-center space-x-2"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </Button>
          </div>
        </div>

        {error && (
          <Card className="p-4 mb-6 bg-red-900/20 border-red-600">
            <p className="text-red-400">{error}</p>
            <Button
              onClick={() => setError(null)}
              variant="ghost"
              className="mt-2 text-red-400 hover:text-red-300"
            >
              Dismiss
            </Button>
          </Card>
        )}

        {/* App Users Section */}
        <Card className="p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-white flex items-center">
              <CheckCircle className="h-5 w-5 text-green-400 mr-2" />
              App Users ({appUsers.length})
            </h2>
          </div>
          
          {autoApprove && (
            <div className="mb-4 rounded-lg border border-gray-700 bg-plex-black/40 p-3 text-xs text-gray-400 space-y-1" data-testid="auto-approve-note">
              {(['movies', 'tv'] as const).map(type => {
                const effect = autoApprove[type];
                return (
                  <p key={type}>
                    {effect.explanation}
                    {effect.fix && (
                      <>
                        {' '}
                        <Link
                          to={sectionPath('downloads', effect.fix)}
                          className="text-plex-orange hover:underline"
                        >
                          {effect.fix === 'release_rules' ? 'Release rules' : 'Download client'}
                        </Link>
                      </>
                    )}
                  </p>
                );
              })}
            </div>
          )}

          {appUsers.length === 0 ? (
            <p className="text-gray-400">No app users found.</p>
          ) : (
            <div className="space-y-3">
              {appUsers.map((appUser) => (
                <div key={appUser.id} className="flex items-center justify-between p-3 bg-plex-gray rounded-lg">
                  <div className="flex items-center space-x-3">
                    <UserAvatar thumb={appUser.thumb} title={appUser.title || appUser.username} size="sm" />
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="text-white font-medium">{appUser.title || appUser.username}</span>
                        {appUser.is_admin && (
                          <Shield className="h-4 w-4 text-plex-orange" title="Administrator" />
                        )}
                      </div>
                      <div className="text-sm text-gray-400">
                        {appUser.email && <span>{appUser.email} • </span>}
                        <span>Plex ID: {appUser.plex_id}</span>
                        {appUser.last_login && (
                          <span> • Last login: {new Date(appUser.last_login).toLocaleDateString()}</span>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2" data-testid={`auto-approve-${appUser.id}`}>
                        {appUser.is_admin ? (
                          <span className="text-xs text-gray-400">Requests are always auto-approved and never limited</span>
                        ) : (
                          (['movies', 'tv'] as const).map(field => {
                            const on = field === 'movies' ? appUser.auto_approve_movies === true : appUser.auto_approve_tv === true;
                            const effect = autoApprove?.[field];
                            return (
                              <button
                                key={field}
                                type="button"
                                aria-pressed={on}
                                disabled={effect ? !effect.applies : false}
                                onClick={() => setAutoApprove(appUser.id, field, !on)}
                                title={effect?.explanation ?? 'Requests skip the approval queue when Radarr or Sonarr downloads them'}
                                className={`px-2 py-0.5 rounded text-xs border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                  on
                                    ? 'bg-plex-orange/20 text-plex-orange border-plex-orange/60'
                                    : 'bg-gray-800 text-gray-300 border-gray-600 hover:border-gray-400'
                                }`}
                              >
                                Auto-approve {field === 'movies' ? 'movies' : 'TV'}
                              </button>
                            );
                          })
                        )}
                      </div>
                      {!appUser.is_admin && (
                        <div className="mt-2">
                          <UserRequestLimits
                            userId={appUser.id}
                            movies={appUser.request_limit_movies}
                            tv={appUser.request_limit_tv}
                            defaults={limitDefaults}
                            onSaved={setRequestLimit}
                            onError={setError}
                          />
                          <div className="mt-1">
                            <UserContentRating
                              userId={appUser.id}
                              value={appUser.max_content_rating}
                              onSaved={setContentRating}
                              onError={setError}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Link
                      to={`/admin/users/${appUser.id}/taste`}
                      className="inline-flex items-center justify-center h-8 w-8 rounded-md text-gray-300 hover:text-plex-orange hover:bg-white/5 transition-colors"
                      title="View Taste Profile"
                    >
                      <Sparkles className="h-4 w-4" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => regenerateUserTasteProfile(appUser.id, appUser.title || appUser.username)}
                      disabled={regeneratingTasteUserId === appUser.id}
                      className="inline-flex items-center justify-center h-8 w-8 rounded-md text-gray-300 hover:text-plex-orange hover:bg-white/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      title={
                        tasteRegenSuccessUserId === appUser.id
                          ? 'Taste portrait regenerated'
                          : 'Force-regenerate taste portrait'
                      }
                    >
                      {tasteRegenSuccessUserId === appUser.id ? (
                        <CheckCircle className="h-4 w-4 text-green-400" />
                      ) : (
                        <RefreshCw className={`h-4 w-4 ${regeneratingTasteUserId === appUser.id ? 'animate-spin' : ''}`} />
                      )}
                    </button>
                    <Button
                      onClick={() => deleteAppUser(appUser.id)}
                      disabled={updatingUser === appUser.id || appUser.id === user.id}
                      variant="ghost"
                      className="text-red-400 hover:text-red-300"
                      title={appUser.id === user.id ? "Cannot delete yourself" : "Delete user"}
                    >
                      {updatingUser === appUser.id ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Plex Users Section */}
        <Card className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-white flex items-center">
              <Users className="h-5 w-5 text-blue-400 mr-2" />
              Users Without App Access ({nonAppUsers.length})
            </h2>
            <Button
              onClick={() => setShowNonAppUsers(!showNonAppUsers)}
              variant="ghost"
              className="text-gray-400 hover:text-white"
            >
              {showNonAppUsers ? (
                <ChevronDown className="h-4 w-4 mr-1" />
              ) : (
                <ChevronRight className="h-4 w-4 mr-1" />
              )}
              {showNonAppUsers ? 'Hide' : 'Show'} Pending Users
            </Button>
          </div>
          
          {showNonAppUsers && (
            <div className="space-y-3 mb-6">
              {nonAppUsers.length > 0 ? (
                nonAppUsers.map((plexUser) => (
                <div key={plexUser.id} className="flex items-center justify-between p-3 bg-gray-800 rounded-lg">
                  <div className="flex items-center space-x-3">
                    <UserAvatar thumb={plexUser.thumb} title={plexUser.title} size="sm" />
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="text-white font-medium">{plexUser.title}</span>
                        {plexUser.admin && (
                          <Shield className="h-4 w-4 text-plex-orange" title="Plex Administrator" />
                        )}
                        {plexUser.guest && (
                          <span className="px-2 py-1 bg-gray-600 text-gray-300 text-xs rounded">Guest</span>
                        )}
                      </div>
                      <div className="text-sm text-gray-400">
                        {plexUser.email && <span>{plexUser.email} • </span>}
                        <span>Username: {plexUser.username}</span>
                      </div>
                    </div>
                  </div>
                  <Button
                    onClick={() => createAppUser(plexUser)}
                    disabled={updatingUser === plexUser.id}
                    variant="secondary"
                    className="flex items-center space-x-2"
                  >
                    {updatingUser === plexUser.id ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    <span>{updatingUser === plexUser.id ? 'Creating...' : 'Grant Access'}</span>
                  </Button>
                </div>
                ))
              ) : (
                <p className="text-gray-400">All Plex server users have been granted app access.</p>
              )}
            </div>
          )}

          <div className="text-sm text-gray-400">
            <p>
              <strong>Total Plex Users:</strong> {plexUsers.length} | 
              <strong className="ml-2">App Users:</strong> {appUsers.length} | 
              <strong className="ml-2">Pending:</strong> {nonAppUsers.length}
            </p>
          </div>
        </Card>

        {/* User Audit Logs Section */}
        <Card className="p-6 mt-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-white flex items-center">
              <Clock className="h-5 w-5 text-purple-400 mr-2" />
              User Audit Logs
              {auditStats && <span className="ml-2 text-gray-400">({auditStats.totalEvents} events in last 30 days)</span>}
            </h2>
            <Button
              onClick={() => setShowAuditLogs(!showAuditLogs)}
              variant="ghost"
              className="text-gray-400 hover:text-white"
            >
              {showAuditLogs ? (
                <ChevronDown className="h-4 w-4 mr-1" />
              ) : (
                <ChevronRight className="h-4 w-4 mr-1" />
              )}
              {showAuditLogs ? 'Hide' : 'Show'} Audit Logs
            </Button>
          </div>

          {showAuditLogs && (
            <div className="space-y-4">
              {/* Stats Overview */}
              {auditStats && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                  <div className="bg-plex-gray p-3 rounded-lg">
                    <div className="text-2xl font-bold text-white">{auditStats.totalEvents}</div>
                    <div className="text-xs text-gray-400">Total Events</div>
                  </div>
                  <div className="bg-plex-gray p-3 rounded-lg">
                    <div className="text-2xl font-bold text-white">{auditStats.recentActivity}</div>
                    <div className="text-xs text-gray-400">Last 24h</div>
                  </div>
                  <div className="bg-plex-gray p-3 rounded-lg">
                    <div className="text-2xl font-bold text-white">{Object.keys(auditStats.eventsByType).length}</div>
                    <div className="text-xs text-gray-400">Event Types</div>
                  </div>
                  <div className="bg-plex-gray p-3 rounded-lg">
                    <div className="text-2xl font-bold text-white">{auditStats.topUsers.length}</div>
                    <div className="text-xs text-gray-400">Active Users</div>
                  </div>
                </div>
              )}

              {/* Filters */}
              <div className="bg-plex-gray p-4 rounded-lg">
                <div className="flex items-center mb-3">
                  <SlidersHorizontal className="h-4 w-4 text-gray-400 mr-2" />
                  <span className="text-white font-medium">Filters</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <select
                    value={auditFilters.event_type}
                    onChange={(e) => handleFilterChange('event_type', e.target.value)}
                    className="bg-gray-800 border border-gray-600 text-white px-3 py-2 rounded-md text-sm"
                  >
                    <option value="">All Event Types</option>
                    <option value="login">Login</option>
                    <option value="logout">Logout</option>
                    <option value="search">Search</option>
                    <option value="movie_view">Movie View</option>
                    <option value="movie_request">Movie Request</option>
                    <option value="list_browse">Collection Browse</option>
                    <option value="settings_change">Settings Change</option>
                    <option value="notification_sent">Notification Sent</option>
                  </select>
                  <select
                    value={auditFilters.category}
                    onChange={(e) => handleFilterChange('category', e.target.value)}
                    className="bg-gray-800 border border-gray-600 text-white px-3 py-2 rounded-md text-sm"
                  >
                    <option value="">All Categories</option>
                    <option value="authentication">Authentication</option>
                    <option value="search">Search</option>
                    <option value="content">Content</option>
                    <option value="settings">Settings</option>
                    <option value="notifications">Notifications</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Username"
                    value={auditFilters.username}
                    onChange={(e) => handleFilterChange('username', e.target.value)}
                    className="bg-gray-800 border border-gray-600 text-white px-3 py-2 rounded-md text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Search..."
                    value={auditFilters.search}
                    onChange={(e) => handleFilterChange('search', e.target.value)}
                    className="bg-gray-800 border border-gray-600 text-white px-3 py-2 rounded-md text-sm"
                  />
                </div>
                <div className="flex items-center space-x-2 mt-3">
                  <Button
                    onClick={applyFilters}
                    variant="secondary"
                    className="flex items-center space-x-2"
                  >
                    <Search className="h-4 w-4" />
                    <span>Apply Filters</span>
                  </Button>
                  <Button
                    onClick={clearFilters}
                    variant="ghost"
                    className="text-gray-400 hover:text-white"
                  >
                    Clear
                  </Button>
                </div>
              </div>

              {/* Audit Logs Table */}
              {auditLogsLoading ? (
                <div className="text-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4"></div>
                  <p className="text-gray-300">Loading audit logs...</p>
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="text-center py-8">
                  <Eye className="h-12 w-12 text-gray-600 mx-auto mb-4" />
                  <p className="text-gray-400">No audit logs found</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-600">
                        <SortableHeader column="created_at">Timestamp</SortableHeader>
                        <SortableHeader column="username">User</SortableHeader>
                        <SortableHeader column="event_type">Event</SortableHeader>
                        <SortableHeader column="event_category">Category</SortableHeader>
                        <th className="text-left text-gray-300 py-3 px-2">Details</th>
                        <th className="text-left text-gray-300 py-3 px-2">IP Address</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                          <td className="py-3 px-2 text-gray-300">
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                          <td className="py-3 px-2 text-white">
                            {log.username || 'Unknown'}
                          </td>
                          <td className="py-3 px-2">
                            <span className="text-purple-400 font-medium">
                              {formatEventType(log.event_type)}
                            </span>
                          </td>
                          <td className="py-3 px-2">
                            <span className="px-2 py-1 bg-gray-700 text-gray-300 text-xs rounded capitalize">
                              {log.event_category}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-gray-300 max-w-xs truncate">
                            {formatEventData(log.event_data)}
                          </td>
                          <td className="py-3 px-2 text-gray-400 text-xs">
                            {log.ip_address || 'Unknown'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pagination */}
              {auditTotalPages > 1 && (
                <div className="flex items-center justify-center space-x-2 mt-6">
                  <Button
                    onClick={() => {
                      const newPage = Math.max(1, auditPage - 1);
                      setAuditPage(newPage);
                    }}
                    disabled={auditPage === 1 || auditLogsLoading}
                    variant="ghost"
                    className="text-gray-400 hover:text-white"
                  >
                    Previous
                  </Button>
                  <span className="text-gray-300">
                    Page {auditPage} of {auditTotalPages}
                  </span>
                  <Button
                    onClick={() => {
                      const newPage = Math.min(auditTotalPages, auditPage + 1);
                      setAuditPage(newPage);
                    }}
                    disabled={auditPage === auditTotalPages || auditLogsLoading}
                    variant="ghost"
                    className="text-gray-400 hover:text-white"
                  >
                    Next
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};