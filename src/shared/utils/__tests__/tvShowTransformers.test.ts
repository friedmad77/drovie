import { describe, it, expect } from 'vitest';
import {
  groupEpisodesBySeasonNumber,
  flattenGroupedEpisodes,
  countGroupedEpisodes,
  normalizeTVShowData,
  normalizeApiTVShowRequest,
  isTVShowData,
  isTVShowRequest,
  isEpisodeData,
  formatRequestedContent,
  formatEpisodeList,
  getEarliestRequestDate,
  groupRequestsByShow,
  mergeShowRequests
} from '../tvShowTransformers';
import type { TVShow, TVShowRequest } from '../../types';

describe('TV Show Transformers', () => {

  describe('Episode Grouping Utilities', () => {

    describe('groupEpisodesBySeasonNumber', () => {
      it('should group episodes by season number', () => {
        const episodes = [
          { season: 1, episode: 1 },
          { season: 1, episode: 2 },
          { season: 2, episode: 1 },
          { season: 1, episode: 3 },
          { season: 2, episode: 2 }
        ];

        const result = groupEpisodesBySeasonNumber(episodes);

        expect(result).toEqual({
          1: [1, 2, 3],
          2: [1, 2]
        });
      });

      it('should handle duplicate episodes', () => {
        const episodes = [
          { season: 1, episode: 1 },
          { season: 1, episode: 1 },
          { season: 1, episode: 2 }
        ];

        const result = groupEpisodesBySeasonNumber(episodes);

        expect(result).toEqual({
          1: [1, 2]
        });
      });

      it('should return empty object for empty array', () => {
        const result = groupEpisodesBySeasonNumber([]);
        expect(result).toEqual({});
      });
    });

    describe('flattenGroupedEpisodes', () => {
      it('should flatten grouped episodes to array', () => {
        const grouped = {
          1: [1, 2, 3],
          2: [1, 2]
        };

        const result = flattenGroupedEpisodes(grouped);

        expect(result).toEqual([
          { season: 1, episode: 1 },
          { season: 1, episode: 2 },
          { season: 1, episode: 3 },
          { season: 2, episode: 1 },
          { season: 2, episode: 2 }
        ]);
      });

      it('should skip "all" values', () => {
        const grouped = {
          1: 'all' as const,
          2: [1, 2]
        };

        const result = flattenGroupedEpisodes(grouped);

        expect(result).toEqual([
          { season: 2, episode: 1 },
          { season: 2, episode: 2 }
        ]);
      });

      it('should handle string keys', () => {
        const grouped = {
          '1': [1, 2],
          '2': [3]
        };

        const result = flattenGroupedEpisodes(grouped);

        expect(result).toEqual([
          { season: 1, episode: 1 },
          { season: 1, episode: 2 },
          { season: 2, episode: 3 }
        ]);
      });
    });

    describe('countGroupedEpisodes', () => {
      it('should count total episodes', () => {
        const grouped = {
          1: [1, 2, 3],
          2: [1, 2],
          3: [5, 6, 7, 8]
        };

        const result = countGroupedEpisodes(grouped);
        expect(result).toBe(9);
      });

      it('should skip "all" values', () => {
        const grouped = {
          1: 'all' as const,
          2: [1, 2, 3]
        };

        const result = countGroupedEpisodes(grouped);
        expect(result).toBe(3);
      });

      it('should return 0 for empty object', () => {
        const result = countGroupedEpisodes({});
        expect(result).toBe(0);
      });
    });
  });

  describe('API Response Normalization', () => {

    describe('normalizeTVShowData', () => {
      it('should normalize snake_case API data to camelCase', () => {
        const apiData = {
          tmdb_id: 123,
          show_title: 'Breaking Bad',
          show_overview: 'A chemistry teacher turns to crime',
          poster_path: '/poster.jpg',
          backdrop_path: '/backdrop.jpg',
          first_air_date: '2008-01-20',
          vote_average: 9.5,
          genre_ids: [18, 80],
          number_of_seasons: 5,
          number_of_episodes: 62,
          imdb_id: 'tt0903747',
          content_rating: 'TV-MA'
        };

        const result = normalizeTVShowData(apiData);

        expect(result.id).toBe(123);
        expect(result.name).toBe('Breaking Bad');
        expect(result.title).toBe('Breaking Bad');
        expect(result.overview).toBe('A chemistry teacher turns to crime');
        expect(result.poster_path).toBe('/poster.jpg');
        expect(result.vote_average).toBe(9.5);
        expect(result.number_of_seasons).toBe(5);
      });

      it('should handle missing fields gracefully', () => {
        const apiData = {
          id: 456,
          name: 'Test Show'
        };

        const result = normalizeTVShowData(apiData);

        expect(result.id).toBe(456);
        expect(result.name).toBe('Test Show');
        expect(result.overview).toBe('');
        expect(result.poster_path).toBeNull();
        expect(result.vote_average).toBe(0);
        expect(result.genre_ids).toEqual([]);
      });

      it('should prefer tmdb_id over id', () => {
        const apiData = {
          id: 100,
          tmdb_id: 200,
          name: 'Test'
        };

        const result = normalizeTVShowData(apiData);
        expect(result.id).toBe(200);
      });
    });

    describe('normalizeApiTVShowRequest', () => {
      it('should transform API request to frontend format', () => {
        const apiRequest = {
          id: 'req-123',
          tmdb_id: 456,
          show_title: 'The Office',
          show_overview: 'A mockumentary sitcom',
          poster_path: '/office.jpg',
          backdrop_path: '/office-bg.jpg',
          first_air_date: '2005-03-24',
          vote_average: 8.8,
          genre_ids: [35],
          number_of_seasons: 9,
          number_of_episodes: 201,
          imdb_id: 'tt0386676',
          content_rating: 'TV-14',
          requested_seasons: [1, 2, 3],
          requested_episodes: [
            { season: 1, episode: 1 },
            { season: 1, episode: 2 },
            { season: 2, episode: 1 }
          ],
          notes: 'Please add soon',
          status: 'wanted' as const,
          requested_by: 'john_doe',
          requestor_email: 'john@example.com',
          requested_at: '2024-01-15T10:00:00Z'
        };

        const result = normalizeApiTVShowRequest(apiRequest);

        expect(result.id).toBe('req-123');
        expect(result.tvshow.id).toBe(456);
        expect(result.tvshow.name).toBe('The Office');
        expect(result.requestedBy).toBe('john_doe');
        expect(result.status).toBe('wanted');
        expect(result.requestedSeasons).toEqual([1, 2, 3]);
        expect(result.requestedEpisodes).toEqual({
          1: [1, 2],
          2: [1]
        });
        expect(result.notes).toBe('Please add soon');
        // PII guard: the requestor's email must never survive normalization
        expect(result).not.toHaveProperty('requestorEmail');
        expect(result.requestedAt).toBeInstanceOf(Date);
      });

      it('should handle missing optional fields', () => {
        const apiRequest = {
          id: 'req-456',
          tmdb_id: 789,
          show_title: 'Show',
          status: 'wanted' as const,
          requested_by: 'user',
          requested_at: '2024-01-01T00:00:00Z'
        } as any;

        const result = normalizeApiTVShowRequest(apiRequest);

        expect(result.id).toBe('req-456');
        expect(result.requestedEpisodes).toBeUndefined();
        expect(result.notes).toBeUndefined();
      });
    });
  });

  describe('Type Guards', () => {

    describe('isTVShowData', () => {
      it('should return true for valid TV show data', () => {
        const data: TVShow = {
          id: 123,
          name: 'Test Show',
          overview: 'Description',
          poster_path: null,
          first_air_date: '2024-01-01',
          vote_average: 8.0,
          genre_ids: []
        };

        expect(isTVShowData(data)).toBe(true);
      });

      it('should return true for data with title instead of name', () => {
        const data = {
          id: 123,
          title: 'Test Show'
        };

        expect(isTVShowData(data)).toBe(true);
      });

      it('should return false for invalid data', () => {
        expect(isTVShowData(null)).toBe(false);
        expect(isTVShowData(undefined)).toBe(false);
        expect(isTVShowData({})).toBe(false);
        expect(isTVShowData({ name: 'No ID' })).toBe(false);
        expect(isTVShowData({ id: 'not-a-number', name: 'Test' })).toBe(false);
      });
    });

    describe('isTVShowRequest', () => {
      it('should return true for valid TV show request', () => {
        const request: TVShowRequest = {
          id: 'req-1',
          tvshow: {
            id: 123,
            name: 'Test',
            overview: '',
            poster_path: null,
            first_air_date: '',
            vote_average: 0,
            genre_ids: []
          },
          requestedBy: 'user',
          requestedAt: new Date(),
          status: 'wanted'
        };

        expect(isTVShowRequest(request)).toBe(true);
      });

      it('should return false for invalid request', () => {
        expect(isTVShowRequest(null)).toBe(false);
        expect(isTVShowRequest({})).toBe(false);
        expect(isTVShowRequest({ id: '1', tvshow: null })).toBe(false);
      });
    });

    describe('isEpisodeData', () => {
      it('should return true for valid episode data', () => {
        const episode = {
          id: 1,
          name: 'Pilot',
          overview: 'First episode',
          vote_average: 8.5,
          vote_count: 100,
          air_date: '2024-01-01',
          episode_number: 1,
          season_number: 1,
          still_path: '/still.jpg',
          runtime: 45
        };

        expect(isEpisodeData(episode)).toBe(true);
      });

      it('should return false for invalid episode data', () => {
        expect(isEpisodeData(null)).toBe(false);
        expect(isEpisodeData({})).toBe(false);
        expect(isEpisodeData({ id: 1, name: 'Missing numbers' })).toBe(false);
      });
    });
  });

  describe('Formatting Utilities', () => {

    describe('formatRequestedContent', () => {
      it('should format "all" seasons', () => {
        const request = {
          requestedSeasons: 'all'
        } as TVShowRequest;

        expect(formatRequestedContent(request)).toBe('All Seasons');
      });

      it('should format single season', () => {
        const request = {
          requestedSeasons: [1]
        } as TVShowRequest;

        expect(formatRequestedContent(request)).toBe('Season 1');
      });

      it('should format multiple seasons', () => {
        const request = {
          requestedSeasons: [1, 2, 3]
        } as TVShowRequest;

        expect(formatRequestedContent(request)).toBe('Seasons 1, 2, 3');
      });

      it('should format episode count', () => {
        const request = {
          requestedEpisodes: {
            1: [1, 2, 3],
            2: [1, 2]
          }
        } as unknown as TVShowRequest;

        expect(formatRequestedContent(request)).toBe('5 episodes');
      });

      it('should format single episode', () => {
        const request = {
          requestedEpisodes: {
            1: [1]
          }
        } as unknown as TVShowRequest;

        expect(formatRequestedContent(request)).toBe('1 episode');
      });

      it('should return default for empty request', () => {
        const request = {} as TVShowRequest;
        expect(formatRequestedContent(request)).toBe('Requested');
      });
    });

    describe('formatEpisodeList', () => {
      it('should format episodes as S##E## format', () => {
        const episodes = {
          1: [1, 2],
          2: [5, 10]
        };

        expect(formatEpisodeList(episodes)).toBe('S01E01, S01E02, S02E05, S02E10');
      });

      it('should handle "all" episodes', () => {
        const episodes = {
          1: 'all' as const,
          2: [1]
        };

        expect(formatEpisodeList(episodes)).toBe('S01 (all), S02E01');
      });

      it('should sort seasons and episodes', () => {
        const episodes = {
          2: [3, 1],
          1: [2, 1]
        };

        expect(formatEpisodeList(episodes)).toBe('S01E01, S01E02, S02E01, S02E03');
      });
    });

    describe('getEarliestRequestDate', () => {
      it('should return earliest date from requests', () => {
        const requests = [
          { requestedAt: new Date('2024-01-15') },
          { requestedAt: new Date('2024-01-10') },
          { requestedAt: new Date('2024-01-20') }
        ] as TVShowRequest[];

        const result = getEarliestRequestDate(requests);

        expect(result).toEqual(new Date('2024-01-10'));
      });

      it('should return null for empty array', () => {
        expect(getEarliestRequestDate([])).toBeNull();
      });

      it('should handle single request', () => {
        const requests = [
          { requestedAt: new Date('2024-01-15') }
        ] as TVShowRequest[];

        const result = getEarliestRequestDate(requests);

        expect(result).toEqual(new Date('2024-01-15'));
      });
    });
  });

  describe('Request Aggregation Utilities', () => {

    describe('groupRequestsByShow', () => {
      it('should group requests by show ID', () => {
        const requests = [
          { tvshow: { id: 1 }, id: 'req-1' },
          { tvshow: { id: 2 }, id: 'req-2' },
          { tvshow: { id: 1 }, id: 'req-3' },
          { tvshow: { id: 3 }, id: 'req-4' },
          { tvshow: { id: 2 }, id: 'req-5' }
        ] as TVShowRequest[];

        const result = groupRequestsByShow(requests);

        expect(Object.keys(result)).toHaveLength(3);
        expect(result[1]).toHaveLength(2);
        expect(result[2]).toHaveLength(2);
        expect(result[3]).toHaveLength(1);
      });

      it('should return empty object for empty array', () => {
        expect(groupRequestsByShow([])).toEqual({});
      });
    });

    describe('mergeShowRequests', () => {
      it('should merge multiple requests for same show', () => {
        const baseShow = {
          id: 123,
          name: 'Test Show',
          overview: '',
          poster_path: null,
          first_air_date: '',
          vote_average: 0,
          genre_ids: []
        };

        const requests = [
          {
            id: 'req-1',
            tvshow: baseShow,
            requestedSeasons: [1, 2],
            requestedEpisodes: { 1: [1, 2] },
            requestedBy: 'user1',
            requestedAt: new Date('2024-01-10'),
            status: 'wanted' as const
          },
          {
            id: 'req-2',
            tvshow: baseShow,
            requestedSeasons: [2, 3],
            requestedEpisodes: { 2: [3, 4] },
            requestedBy: 'user2',
            requestedAt: new Date('2024-01-05'),
            status: 'wanted' as const
          }
        ] as TVShowRequest[];

        const result = mergeShowRequests(requests);

        expect(result.requestedSeasons).toEqual([1, 2, 3]);
        expect(result.requestedEpisodes).toEqual({
          1: [1, 2],
          2: [3, 4]
        });
        expect(result.requestedAt).toEqual(new Date('2024-01-05'));
      });

      it('should handle "all" seasons override', () => {
        const baseShow = {
          id: 123,
          name: 'Test',
          overview: '',
          poster_path: null,
          first_air_date: '',
          vote_average: 0,
          genre_ids: []
        };

        const requests = [
          {
            id: 'req-1',
            tvshow: baseShow,
            requestedSeasons: [1, 2],
            requestedBy: 'user',
            requestedAt: new Date(),
            status: 'wanted' as const
          },
          {
            id: 'req-2',
            tvshow: baseShow,
            requestedSeasons: 'all',
            requestedBy: 'user',
            requestedAt: new Date(),
            status: 'wanted' as const
          }
        ] as TVShowRequest[];

        const result = mergeShowRequests(requests);

        expect(result.requestedSeasons).toBe('all');
      });

      it('should return single request unchanged', () => {
        const request = {
          id: 'req-1',
          tvshow: { id: 1 } as TVShow,
          requestedBy: 'user',
          requestedAt: new Date(),
          status: 'wanted' as const
        } as TVShowRequest;

        const result = mergeShowRequests([request]);

        expect(result).toEqual(request);
      });

      it('should throw error for empty array', () => {
        expect(() => mergeShowRequests([])).toThrow('Cannot merge empty request array');
      });
    });
  });
});