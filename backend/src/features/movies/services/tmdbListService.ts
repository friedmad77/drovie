import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import settingsService from '../../admin/services/settingsService';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { assertNoMaterialShrink } from './curatedListShrinkGuard';

const logger = createServiceLogger('TMDBList');

interface TMDBListItem {
  id: number;
  title: string;
  original_title: string;
  release_date: string;
  overview: string;
  poster_path: string;
  backdrop_path: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
}

interface TMDBList {
  id: number;
  name: string;
  description: string;
  item_count: number;
  items: TMDBListItem[];
  created_by: string;
}

interface CuratedList {
  id: number;
  name: string;
  description: string;
  category: string;
  source_type: 'trakt' | 'tmdb';
  trakt_list_id?: string;
  trakt_slug?: string;
  tmdb_list_id?: number;
  last_synced: Date | null;
  is_active: boolean;
  sort_order: number;
}

class TMDBListService {
  async getTMDBList(listId: number): Promise<TMDBList> {
    const tmdbApiKey = await settingsService.getSetting('tmdb_api_key');
    if (!tmdbApiKey?.value) {
      throw new Error('TMDB API key not configured');
    }

    try {
      const response = await tmdbGet(`/list/${listId}`, {
        params: {
          api_key: tmdbApiKey.value,
          language: 'en-US'
        },
        timeout: 15000
      });

      return response.data;
    } catch (error) {
      logger.error('Failed to get TMDB list:', error);
      throw error;
    }
  }

  async syncTMDBList(list: CuratedList, options: { allowShrink?: boolean } = {}): Promise<void> {
    if (!list.tmdb_list_id) {
      logger.debug(`List ${list.id} (${list.name}) has no TMDB list ID configured - skipping sync`);
      return;
    }

    logger.debug(`Syncing TMDB list: ${list.name} (ID: ${list.tmdb_list_id})`);

    try {
      // Get list data from TMDB
      const tmdbList = await this.getTMDBList(list.tmdb_list_id);
      
      if (!tmdbList.items || tmdbList.items.length === 0) {
        logger.debug(`No movies found in TMDB list ${list.name}`);
        return;
      }

      // TMDB lists can occasionally include duplicate items; de-dupe by TMDB id
      // while preserving list order (first occurrence wins).
      const seen = new Set<number>();
      const movies = tmdbList.items
        .filter((item) => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        })
        .map((item, index) => ({
          tmdb_id: item.id,
          trakt_id: null as number | null, // TMDB lists don't have Trakt IDs
          position: index + 1,
          media_type: 'movie' as const,
        }));

      // Refuse a materially truncated result before anything is deleted. Same
      // DELETE-then-reinsert exposure as the Trakt path, so the same guard applies.
      await assertNoMaterialShrink(list.id, list.name, movies.length, options);

      // Start transaction
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Clear existing items for this list
        await client.query('DELETE FROM list_items WHERE list_id = $1', [list.id]);

        // Insert new items
        for (const movie of movies) {
          await client.query(
            `
              INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position)
              VALUES ($1, $2, $3, $4, $5)
              ON CONFLICT (list_id, tmdb_id, media_type) DO UPDATE SET
                trakt_id = EXCLUDED.trakt_id,
                position = EXCLUDED.position,
                added_at = CURRENT_TIMESTAMP
            `,
            [list.id, movie.tmdb_id, movie.media_type, movie.trakt_id, movie.position]
          );
        }

        // Update last_synced timestamp
        await client.query(
          'UPDATE curated_lists SET last_synced = CURRENT_TIMESTAMP WHERE id = $1',
          [list.id]
        );

        await client.query('COMMIT');
        logger.debug(`✅ Synced ${movies.length} items for TMDB list: ${list.name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      logger.error(`Failed to sync TMDB list ${list.id}:`, error);
      throw error;
    }
  }

  async testTMDBConnection(): Promise<boolean> {
    const tmdbApiKey = await settingsService.getSetting('tmdb_api_key');
    if (!tmdbApiKey?.value) {
      return false;
    }

    try {
      // Test with a simple API call
      const response = await tmdbGet('/configuration', {
        params: {
          api_key: tmdbApiKey.value
        },
        timeout: 10000
      });
      return response.status === 200;
    } catch (error) {
      logger.error('TMDB connection test failed:', error);
      return false;
    }
  }

  async isConfigured(): Promise<boolean> {
    const tmdbApiKey = await settingsService.getSetting('tmdb_api_key');
    return !!(tmdbApiKey?.value);
  }

  async getPopularLists(): Promise<Array<{
    id: number;
    name: string;
    description: string;
    item_count: number;
    created_by: string;
  }>> {
    // Since TMDB doesn't have a "discover popular lists" endpoint,
    // we provide a curated list of well-known public lists
    const popularLists = [
      {
        id: 634,
        name: "Top 250 IMDB",
        description: "The top 250 movies as rated by IMDb users",
        item_count: 250,
        created_by: "IMDb"
      },
      {
        id: 10265,
        name: "IMDb Top 250 Movies",
        description: "Alternative IMDb Top 250 movies list",
        item_count: 250,
        created_by: "IMDb"
      },
      {
        id: 41917,
        name: "Oscar Winners",
        description: "Academy Award winning films, directors, actors and actresses",
        item_count: 500,
        created_by: "TMDB"
      },
      {
        id: 1,
        name: "The Marvel Universe",
        description: "Live action comic book movies from the Marvel franchise",
        item_count: 50,
        created_by: "Marvel"
      },
      {
        id: 9387,
        name: "Marvel Cinematic Universe (MCU)",
        description: "Complete list of every movie created by the MCU",
        item_count: 30,
        created_by: "Marvel Studios"
      },
      {
        id: 8359,
        name: "Marvel Movies",
        description: "Collection of movies in the Marvel Cinematic Universe",
        item_count: 35,
        created_by: "Marvel"
      },
      {
        id: 84979,
        name: "Marvel Cinematic Universe",
        description: "Official Marvel Cinematic Universe movie collection",
        item_count: 30,
        created_by: "Marvel Studios"
      },
      {
        id: 12179,
        name: "The Entire Marvel Cinematic Universe",
        description: "Complete MCU viewing experience list",
        item_count: 40,
        created_by: "MCU Fan"
      },
      {
        id: 68333,
        name: "Marvel & DC Movies",
        description: "Collection of both Marvel and DC comic book movies",
        item_count: 80,
        created_by: "Comic Fans"
      }
    ];

    // Optionally validate these lists exist by calling TMDB API
    // For now, return the curated list directly
    return popularLists;
  }
}

export default new TMDBListService();