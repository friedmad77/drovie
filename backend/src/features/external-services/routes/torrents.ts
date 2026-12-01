import { Router, Request } from 'express';
import { authenticateToken } from '../../../shared/middleware/auth';
import settingsService from '../../admin/services/settingsService';
import torrentFilteringService from '../../torrents/services/torrentFilteringService';
import torrentScoringService from '../../torrents/services/torrentScoringService';
import { createServiceLogger } from '../../../utils/logger';
import { isUnderBaseUrl } from '../../../shared/utils/safeText';

const logger = createServiceLogger('Torrents');
const router = Router();

interface TorrentResult {
  title: string;
  size: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  downloadUrl: string;
  detailsUrl?: string;
  tracker: string;
  quality?: string;
  resolution?: string;
  score?: number;
  scoreConfidence?: 'high' | 'medium' | 'low';
}

interface JackettResponse {
  Results: Array<{
    Title: string;
    Size: number;
    Seeders: number;
    Peers: number;
    Link: string;
    Tracker: string;
    CategoryDesc: string;
    Comments?: string;
    Guid?: string;
    Details?: string;
  }>;
}

interface JackettIndexer {
  id: string;
  name: string;
  description: string;
  language: string;
  type: string;
  configured: boolean;
  last_error?: string;
}

interface JackettServerConfig {
  version?: string;
}

interface AuthenticatedRequest extends Request {
  user: {
    id: number;
    username: string;
    isAdmin: boolean;
  };
}

// Search torrents for a movie or TV episode (admin only)
router.get('/search', authenticateToken, async (req, res) => {
  try {
    const { query, year, imdbId, excludeTerms, contentType, showName, season, episode, showYear, episodeTitle } = req.query;
    const user = (req as AuthenticatedRequest).user;

    // Only allow admin users to search torrents
    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    if (!query) {
      return res.status(400).json({ error: 'Search query is required' });
    }

    // Get Jackett configuration from settings
    const jackettConfig = await settingsService.getJackettConfig();

    // Use custom exclusion terms if provided, otherwise use defaults from config
    const customExcludeTerms = excludeTerms ?
      (excludeTerms as string).split(',').map(term => term.trim()).filter(Boolean) :
      jackettConfig.excludeTerms;
    
    if (!jackettConfig.enabled) {
      return res.status(503).json({ error: 'Torrent search is disabled' });
    }
    
    if (!jackettConfig.url || !jackettConfig.apiKey) {
      return res.status(500).json({ error: 'Jackett not properly configured' });
    }

    // Build search query with improved logic for different content types
    let searchQuery = query as string;
    let searchMode = 'search'; // Default to basic search
    
    if (contentType === 'episode' && showName && season && episode) {
      // TV Episode search - build specific query patterns
      const seasonPadded = String(season).padStart(2, '0');
      const episodePadded = String(episode).padStart(2, '0');

      // Primary pattern: "Show Name S01E01"
      searchQuery = `${showName} S${seasonPadded}E${episodePadded}`;
      searchMode = 'search';
      logger.info(`Torrent search: episode - "${searchQuery}"`);
    } else if (contentType === 'season' && showName && season) {
      // Season pack search
      const seasonPadded = String(season).padStart(2, '0');
      searchQuery = `${showName} S${seasonPadded}`;
      searchMode = 'search';
      logger.info(`Torrent search: season - "${searchQuery}"`);
    } else if (imdbId) {
      // Use movie-specific search if IMDB ID is available
      searchMode = 'movie';
      logger.info(`Torrent search: ${searchMode} mode - "${searchQuery}" ${imdbId ? `(${imdbId})` : ''}`);
    } else if (year) {
      // For text search, add year to improve results
      searchQuery += ` ${year}`;
    }

    // Search all configured indexers with optimized parameters
    const searchUrl = `${jackettConfig.url}/api/v2.0/indexers/all/results`;

    // Use appropriate categories based on content type
    const searchCategories = contentType === 'episode'
      ? ['5000', '5030', '5040'] // TV categories for episodes (TV HD, TV SD, TV UHD)
      : jackettConfig.categories; // Use configured categories for movies

    const searchParams = new URLSearchParams({
      apikey: jackettConfig.apiKey,
      t: searchMode, // Use movie search for IMDB IDs, basic search otherwise
      Category: searchCategories.join(','), // Category filtering at Jackett level
    });

    // Add search parameters based on mode
    if (searchMode === 'movie' && imdbId) {
      searchParams.append('imdbid', imdbId as string);
      // For movie search, also include query as fallback
      searchParams.append('q', searchQuery);
    } else {
      searchParams.append('Query', searchQuery);
      // Add IMDB ID as additional parameter for basic search if available
      if (imdbId) {
        searchParams.append('imdbid', imdbId as string);
      }
    }

    const response = await fetch(`${searchUrl}?${searchParams}`);

    if (!response.ok) {
      throw new Error(`Jackett API error: ${response.status}`);
    }

    const data = await response.json() as JackettResponse;
    logger.info(`Found ${data.Results.length} torrents from Jackett`);

    // Determine content type for filtering
    let filterContentType: 'movie' | 'episode' | 'season';
    if (contentType === 'episode' && showName && season && episode) {
      filterContentType = 'episode';
    } else if (contentType === 'season' && showName && season) {
      filterContentType = 'season';
    } else {
      filterContentType = 'movie'; // Default to movie for general searches
    }

    // Use shared filtering service (returns results, stats, and detailed decisions)
    const { results: filteredResults, stats, decisions } = await torrentFilteringService.filterTorrents(data.Results, {
      contentType: filterContentType,
      // Movie-specific
      movieTitle: filterContentType === 'movie' ? query as string : undefined,
      movieYear: filterContentType === 'movie' && year ? Number(year) : undefined,
      // Episode-specific
      showName: contentType === 'episode' && showName ? showName as string : undefined,
      seasonNumber: contentType === 'episode' && season ? Number(season) : undefined,
      episodeNumber: contentType === 'episode' && episode ? Number(episode) : undefined,
      showYear: contentType === 'episode' && showYear ? Number(showYear) : undefined,
      episodeTitle: contentType === 'episode' && episodeTitle ? episodeTitle as string : undefined,
      // Season-specific (reuse episode fields)
      // showName, seasonNumber, showYear already set above
      // Custom overrides
      excludeTerms: customExcludeTerms
    });

    // Determine media type for scoring
    const mediaType = contentType === 'episode' ? 'episode' :
                      contentType === 'season' ? 'season' : 'movie';

    // Score all filtered torrents
    const scoredResults = await torrentScoringService.scoreTorrents(
      filteredResults.map(r => ({
        title: r.title,
        size: r.size,
        seeders: r.seeders,
        quality: r.quality,
        resolution: r.resolution,
        source: r.resolution, // resolution field often contains source info
        tracker: r.tracker
      })),
      mediaType
    );

    // Create a map of title to score for quick lookup
    const scoreMap = new Map(
      scoredResults.map(s => [s.torrent.title, s.score])
    );

    // Format the results for API response with scores
    const results: TorrentResult[] = filteredResults.map(result => {
      const scoreInfo = scoreMap.get(result.title);
      return {
        title: result.title,
        size: formatBytes(result.size),
        sizeBytes: result.size,
        seeders: result.seeders,
        leechers: result.leechers,
        downloadUrl: result.downloadUrl,
        detailsUrl: result.detailsUrl,
        tracker: result.tracker,
        quality: result.quality,
        resolution: result.resolution,
        score: scoreInfo?.total,
        scoreConfidence: scoreInfo?.confidence
      };
    });

    // Sort by score (descending) as default, falling back to seeders
    results.sort((a, b) => {
      const scoreA = a.score ?? 0;
      const scoreB = b.score ?? 0;
      if (scoreA !== scoreB) return scoreB - scoreA;
      return b.seeders - a.seeders;
    });

    // Prevent caching of torrent search results
    res.set({
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });

    res.json({
      query: searchQuery,
      results: results.slice(0, jackettConfig.maxResults),
      filters: {
        categories: jackettConfig.categories,
        excludeTerms: customExcludeTerms,
        defaultExcludeTerms: jackettConfig.excludeTerms,
        minSeeders: jackettConfig.minSeeders,
        totalResults: stats.totalResults,
        filteredResults: results.length,
        stats: stats
      },
      // Add detailed filtering logs for transparency
      detailedLogs: {
        filtering: {
          jackettResultsCount: data.Results.length,
          filteringStats: stats,
          filteringDecisions: decisions,
          searchQuery: searchQuery
        }
      }
    });

  } catch (error) {
    logger.error('Torrent search error:', error);
    // SECURITY: Don't expose internal error details to clients
    res.status(500).json({
      error: 'Failed to search torrents'
    });
  }
});

// Get Jackett indexer status (admin only)
router.get('/indexers', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    // Get Jackett configuration from settings
    const jackettConfig = await settingsService.getJackettConfig();
    
    if (!jackettConfig.url || !jackettConfig.apiKey) {
      return res.status(500).json({ error: 'Jackett not properly configured' });
    }

    const response = await fetch(`${jackettConfig.url}/api/v2.0/indexers?apikey=${jackettConfig.apiKey}`);
    
    if (!response.ok) {
      throw new Error(`Jackett API error: ${response.status}`);
    }

    const indexers = await response.json() as JackettIndexer[];
    
    res.json({
      indexers: indexers.map((indexer) => ({
        id: indexer.id,
        name: indexer.name,
        description: indexer.description,
        language: indexer.language,
        type: indexer.type,
        configured: indexer.configured,
        lastError: indexer.last_error
      }))
    });

  } catch (error) {
    logger.error('Indexer status error:', error);
    // SECURITY: Don't expose internal error details to clients
    res.status(500).json({
      error: 'Failed to get indexer status'
    });
  }
});

// Get Jackett status and configuration (admin only)
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const jackettConfig = await settingsService.getJackettConfig();
    
    let status = 'disconnected';
    let version = null;
    let indexerCount = 0;
    let configuredTrackers: string[] = [];

    if (jackettConfig.url && jackettConfig.apiKey) {
      try {
        // First check if we can connect to Jackett server at all
        const basicResponse = await fetch(`${jackettConfig.url}/`, {
          signal: AbortSignal.timeout(jackettConfig.timeout)
        });
        
        // If we can connect to the server, mark as connected
        if (basicResponse.status !== 0) {
          status = 'connected';
          
          // Try to get server config - this endpoint may require authentication
          try {
            const serverResponse = await fetch(`${jackettConfig.url}/api/v2.0/server/config?apikey=${jackettConfig.apiKey}`, {
              signal: AbortSignal.timeout(jackettConfig.timeout)
            });
            
            if (serverResponse.ok) {
              const serverData = await serverResponse.json() as JackettServerConfig;
              version = serverData.version;
            }
          } catch {
            // Server config endpoint failed, but search is working
            version = 'Search Active';
          }

          // Try to get indexer information
          try {
            const indexersResponse = await fetch(`${jackettConfig.url}/api/v2.0/indexers?apikey=${jackettConfig.apiKey}`, {
              signal: AbortSignal.timeout(jackettConfig.timeout)
            });
            
            if (indexersResponse.ok) {
              const indexers = await indexersResponse.json() as JackettIndexer[];
              indexerCount = indexers.length;
              configuredTrackers = indexers
                .filter(indexer => indexer.configured)
                .map(indexer => indexer.name);
              
              // Update configured trackers in database
              await settingsService.updateJackettTrackers(configuredTrackers);
            } else {
              // API calls require authentication - try to test search functionality
              try {
                const searchTest = await fetch(`${jackettConfig.url}/api/v2.0/indexers/all/results?apikey=${jackettConfig.apiKey}&Query=test&limit=1`, {
                  signal: AbortSignal.timeout(5000)
                });
                if (searchTest.ok) {
                  // Search works, so we have at least some indexers configured
                  indexerCount = 1; // We know search works, but can't get exact count
                  configuredTrackers = ['Available (Login Required)'];
                }
              } catch {
                indexerCount = 0;
                configuredTrackers = [];
              }
            }
          } catch {
            // Indexers endpoint failed, try search test
            try {
              const searchTest = await fetch(`${jackettConfig.url}/api/v2.0/indexers/all/results?apikey=${jackettConfig.apiKey}&Query=test&limit=1`, {
                signal: AbortSignal.timeout(5000)
              });
              if (searchTest.ok) {
                indexerCount = 1; // Search works
                configuredTrackers = ['Available (Login Required)'];
              }
            } catch {
              indexerCount = 0;
              configuredTrackers = [];
            }
          }
        }
      } catch (error) {
        logger.error('Error checking Jackett status:', error);
        // Only mark as error if we can't connect at all
        if (error instanceof Error && error.message.includes('fetch failed')) {
          status = 'error';
        } else {
          status = 'connected'; // Connection works but API might need auth
        }
      }
    }

    res.json({
      enabled: jackettConfig.enabled,
      url: jackettConfig.url,
      status,
      version,
      indexerCount,
      configuredTrackers,
      timeout: jackettConfig.timeout
    });

  } catch (error) {
    logger.error('Jackett status error:', error);
    res.status(500).json({ 
      error: 'Failed to get Jackett status',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Download torrent file via proxy (admin only)
router.get('/download', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { url } = req.query;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'Download URL is required' });
    }

    // Get Jackett configuration to validate the request
    const jackettConfig = await settingsService.getJackettConfig();
    
    if (!jackettConfig.enabled || !jackettConfig.url) {
      return res.status(503).json({ error: 'Jackett not properly configured' });
    }

    // Ensure the URL is from our configured Jackett instance for security.
    // Compare parsed origins: a bare `startsWith` lets
    // `http://jackett:9117.evil.test/` through for a base of `http://jackett:9117`.
    if (!isUnderBaseUrl(url, jackettConfig.url)) {
      return res.status(400).json({ error: 'Invalid download URL' });
    }

    logger.info('Proxying torrent download:', url);

    // Fetch the torrent file from Jackett
    const response = await fetch(url, {
      signal: AbortSignal.timeout(jackettConfig.timeout)
    });

    if (!response.ok) {
      throw new Error(`Failed to download torrent: ${response.status}`);
    }

    // Get filename from URL or use default
    let filename = 'torrent.torrent';
    const urlPath = new URL(url).pathname;
    const match = urlPath.match(/([^/]+\.torrent)$/);
    if (match) {
      filename = match[1];
    }

    // Set appropriate headers for file download
    res.setHeader('Content-Type', 'application/x-bittorrent');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    
    // Stream the torrent file to the client
    const torrentBuffer = await response.arrayBuffer();
    res.send(Buffer.from(torrentBuffer));

  } catch (error) {
    logger.error('Torrent download error:', error);
    res.status(500).json({ 
      error: 'Failed to download torrent',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Test Jackett connection (admin only)
router.post('/test', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { url, apiKey } = req.body;

    if (!url || !apiKey) {
      return res.status(400).json({ error: 'URL and API key are required' });
    }

    // Test the connection - first try basic connectivity
    const basicResponse = await fetch(`${url}/`, {
      signal: AbortSignal.timeout(5000)
    });

    // Accept various response codes that indicate Jackett is running
    if (!basicResponse.ok && ![302, 400, 401, 403].includes(basicResponse.status)) {
      throw new Error(`Cannot connect to Jackett server: ${basicResponse.status}`);
    }

    let version = 'Connected';
    
    // Try to get server config
    try {
      const serverResponse = await fetch(`${url}/api/v2.0/server/config?apikey=${apiKey}`, {
        signal: AbortSignal.timeout(5000)
      });
      
      if (serverResponse.ok) {
        const serverData = await serverResponse.json() as JackettServerConfig;
        version = serverData.version || 'API Available';
      }
    } catch {
      // Server config failed, try search test as fallback
      try {
        const searchTest = await fetch(`${url}/api/v2.0/indexers/all/results?apikey=${apiKey}&Query=test&limit=1`, {
          signal: AbortSignal.timeout(5000)
        });
        if (searchTest.ok) {
          version = 'Search API Available';
        } else if (searchTest.status === 401) {
          throw new Error('Invalid API key');
        }
      } catch (searchError) {
        if (searchError instanceof Error && searchError.message === 'Invalid API key') {
          throw searchError;
        }
        version = 'Basic Connection Only';
      }
    }
    
    res.json({
      success: true,
      message: 'Connection successful',
      version: version
    });

  } catch (error) {
    logger.error('Jackett test error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Connection failed',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Helper function for formatting bytes
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}



export default router;
