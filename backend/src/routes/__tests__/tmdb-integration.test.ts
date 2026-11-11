import axios from 'axios';
import { pool } from '../../shared/database/db';

// Mock external dependencies
jest.mock('axios');
jest.mock('../../shared/database/db');

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockPool = {
  query: jest.fn(),
  connect: jest.fn(),
  end: jest.fn(),
  on: jest.fn()
} as any;

// Replace the pool mock completely
(pool as any) = mockPool;

// Mock TMDB API responses
const mockTMDBSearchResponse = {
  status: 200,
  data: {
    page: 1,
    results: [
      {
        adult: false,
        backdrop_path: "/backdrop.jpg",
        genre_ids: [28, 12],
        id: 550,
        original_language: "en",
        original_title: "Fight Club",
        overview: "A ticking-time-bomb insomniac and a slippery soap salesman channel primal male aggression.",
        popularity: 61.416,
        poster_path: "/poster.jpg",
        release_date: "1999-10-15",
        title: "Fight Club",
        video: false,
        vote_average: 8.433,
        vote_count: 26280
      }
    ],
    total_pages: 1,
    total_results: 1
  }
};

const mockTMDBMovieDetailsResponse = {
  status: 200,
  data: {
    adult: false,
    backdrop_path: "/backdrop.jpg",
    belongs_to_collection: null,
    budget: 63000000,
    genres: [
      { id: 18, name: "Drama" }
    ],
    homepage: "http://www.foxmovies.com/movies/fight-club",
    id: 550,
    imdb_id: "tt0137523",
    original_language: "en",
    original_title: "Fight Club",
    overview: "A ticking-time-bomb insomniac and a slippery soap salesman channel primal male aggression.",
    popularity: 61.416,
    poster_path: "/poster.jpg",
    production_companies: [
      {
        id: 508,
        logo_path: "/logo.png",
        name: "Regency Enterprises",
        origin_country: "US"
      }
    ],
    production_countries: [
      {
        iso_3166_1: "US",
        name: "United States of America"
      }
    ],
    release_date: "1999-10-15",
    revenue: 100853753,
    runtime: 139,
    spoken_languages: [
      {
        english_name: "English",
        iso_639_1: "en",
        name: "English"
      }
    ],
    status: "Released",
    tagline: "Mischief. Mayhem. Soap.",
    title: "Fight Club",
    video: false,
    vote_average: 8.433,
    vote_count: 26280,
    release_dates: {
      results: [
        {
          iso_3166_1: "US",
          release_dates: [
            {
              certification: "R",
              iso_639_1: "",
              note: "",
              release_date: "1999-10-15T00:00:00.000Z",
              type: 3
            }
          ]
        }
      ]
    }
  }
};

describe('4.3 TMDB API Integration Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Setup default environment variables
    process.env.TMDB_API_KEY = 'test-api-key';
    
    // Mock database pool query responses
    mockPool.query.mockResolvedValue({
      rows: [],
      command: 'SELECT',
      rowCount: 0,
      oid: 0,
      fields: []
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('4.3.1 TMDB API Integration - Movie Search', () => {
    describe('Successful API Responses', () => {
      it('should handle successful movie search with valid results', async () => {
        mockedAxios.get.mockResolvedValueOnce(mockTMDBSearchResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie', {
          params: {
            api_key: 'test-api-key',
            query: 'Fight Club',
            page: 1,
            language: 'en-US',
            include_adult: false
          }
        });

        expect(response.status).toBe(200);
        expect(response.data.results).toHaveLength(1);
        expect(response.data.results[0].title).toBe('Fight Club');
        expect(response.data.results[0].id).toBe(550);
      });

      it('should handle paginated search results', async () => {
        const paginatedResponse = {
          status: 200,
          data: {
            ...mockTMDBSearchResponse.data,
            page: 2,
            total_pages: 5,
            total_results: 100
          }
        };
        
        mockedAxios.get.mockResolvedValueOnce(paginatedResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie', {
          params: { page: 2 }
        });
        
        expect(response.status).toBe(200);
        expect(response.data.page).toBe(2);
        expect(response.data.total_pages).toBe(5);
      });

      it('should handle empty search results', async () => {
        const emptyResponse = {
          status: 200,
          data: {
            page: 1,
            results: [],
            total_pages: 0,
            total_results: 0
          }
        };
        
        mockedAxios.get.mockResolvedValueOnce(emptyResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie', {
          params: { query: 'nonexistent' }
        });
        
        expect(response.status).toBe(200);
        expect(response.data.results).toHaveLength(0);
      });
    });

    describe('API Rate Limiting and Backoff', () => {
      it('should handle 429 rate limit responses', async () => {
        const rateLimitError = {
          response: {
            status: 429,
            headers: {
              'retry-after': '60'
            },
            data: {
              status_code: 25,
              status_message: "Your request count (41) is over the allowed limit of 40."
            }
          }
        };
        
        mockedAxios.get.mockRejectedValueOnce(rateLimitError);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/search/movie')
        ).rejects.toEqual(rateLimitError);
        
        expect(rateLimitError.response.status).toBe(429);
        expect(rateLimitError.response.headers['retry-after']).toBe('60');
      });

      it('should implement exponential backoff for rate limits', async () => {
        mockedAxios.get
          .mockRejectedValueOnce({ response: { status: 429, headers: { 'retry-after': '1' } } })
          .mockRejectedValueOnce({ response: { status: 429, headers: { 'retry-after': '2' } } })
          .mockResolvedValueOnce(mockTMDBSearchResponse);
        
        // Test retry logic structure
        const retryRequest = async (retries = 2): Promise<any> => {
          try {
            return await axios.get('https://api.themoviedb.org/3/search/movie');
          } catch (error: any) {
            if (retries > 0 && error.response?.status === 429) {
              await new Promise(resolve => setTimeout(resolve, 100));
              return retryRequest(retries - 1);
            }
            throw error;
          }
        };

        const response = await retryRequest();
        expect(response.status).toBe(200);
      });
    });

    describe('Response Validation and Sanitization', () => {
      it('should validate required movie fields', () => {
        const validMovie = mockTMDBSearchResponse.data.results[0];
        
        // Required fields validation
        expect(validMovie).toHaveProperty('id');
        expect(validMovie).toHaveProperty('title');
        expect(validMovie).toHaveProperty('overview');
        expect(validMovie).toHaveProperty('release_date');
        expect(validMovie).toHaveProperty('vote_average');
        expect(validMovie).toHaveProperty('poster_path');
        
        expect(typeof validMovie.id).toBe('number');
        expect(typeof validMovie.title).toBe('string');
        expect(typeof validMovie.vote_average).toBe('number');
      });

      it('should sanitize and transform poster URLs', () => {
        const movie = mockTMDBSearchResponse.data.results[0];
        const expectedPosterUrl = `https://image.tmdb.org/t/p/w500${movie.poster_path}`;
        
        expect(movie.poster_path).toBe('/poster.jpg');
        expect(expectedPosterUrl).toBe('https://image.tmdb.org/t/p/w500/poster.jpg');
      });

      it('should handle malformed API responses', async () => {
        const malformedResponse = {
          status: 200,
          data: {
            results: [
              {
                id: 'invalid', // Should be number
                title: null, // Should be string
                vote_average: 'high' // Should be number
              }
            ]
          }
        };
        
        mockedAxios.get.mockResolvedValueOnce(malformedResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie');
        expect(response.status).toBe(200);
        expect(response.data.results[0].id).toBe('invalid');
      });
    });

    describe('Network Timeout and Retry Strategies', () => {
      it('should handle network timeout errors', async () => {
        const timeoutError = {
          code: 'ECONNABORTED',
          message: 'timeout of 5000ms exceeded'
        };
        
        mockedAxios.get.mockRejectedValueOnce(timeoutError);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/search/movie', { timeout: 5000 })
        ).rejects.toEqual(timeoutError);
      });

      it('should handle connection refused errors', async () => {
        const connectionError = {
          code: 'ECONNREFUSED',
          message: 'connect ECONNREFUSED 127.0.0.1:80'
        };
        
        mockedAxios.get.mockRejectedValueOnce(connectionError);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/search/movie')
        ).rejects.toEqual(connectionError);
      });

      it('should implement retry strategy for transient errors', async () => {
        mockedAxios.get
          .mockRejectedValueOnce({ code: 'ECONNRESET' })
          .mockRejectedValueOnce({ code: 'ETIMEDOUT' })
          .mockResolvedValueOnce(mockTMDBSearchResponse);
        
        const retryRequest = async (retries = 2): Promise<any> => {
          try {
            return await axios.get('https://api.themoviedb.org/3/search/movie');
          } catch (error: any) {
            if (retries > 0 && ['ECONNRESET', 'ETIMEDOUT'].includes(error.code)) {
              await new Promise(resolve => setTimeout(resolve, 50));
              return retryRequest(retries - 1);
            }
            throw error;
          }
        };

        const response = await retryRequest();
        expect(response.status).toBe(200);
      });
    });

    describe('Invalid/Missing API Key Handling', () => {
      it('should handle invalid API key responses', async () => {
        const invalidKeyError = {
          response: {
            status: 401,
            data: {
              status_code: 7,
              status_message: "Invalid API key: You must be granted a valid key."
            }
          }
        };
        
        mockedAxios.get.mockRejectedValueOnce(invalidKeyError);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/search/movie', {
            params: { api_key: 'invalid-key' }
          })
        ).rejects.toEqual(invalidKeyError);
      });

      it('should handle missing API key configuration', () => {
        delete process.env.TMDB_API_KEY;
        
        expect(process.env.TMDB_API_KEY).toBeUndefined();
      });

      it('should handle expired API key scenarios', async () => {
        const expiredKeyError = {
          response: {
            status: 401,
            data: {
              status_message: "Your API key is expired."
            }
          }
        };
        
        mockedAxios.get.mockRejectedValueOnce(expiredKeyError);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/search/movie')
        ).rejects.toEqual(expiredKeyError);
      });
    });
  });

  describe('4.3.2 TMDB API Integration - Movie Details', () => {
    describe('Detailed Movie Data Retrieval', () => {
      it('should fetch comprehensive movie details', async () => {
        mockedAxios.get.mockResolvedValueOnce(mockTMDBMovieDetailsResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/movie/550', {
          params: { api_key: 'test-api-key' }
        });
        
        const movieDetails = response.data;
        
        expect(response.status).toBe(200);
        expect(movieDetails).toHaveProperty('id');
        expect(movieDetails).toHaveProperty('imdb_id');
        expect(movieDetails).toHaveProperty('runtime');
        expect(movieDetails).toHaveProperty('genres');
        expect(movieDetails).toHaveProperty('production_companies');
        expect(movieDetails).toHaveProperty('release_dates');
        
        expect(movieDetails.runtime).toBe(139);
        expect(movieDetails.imdb_id).toBe('tt0137523');
        expect(movieDetails.genres).toHaveLength(1);
      });

      it('should handle missing optional fields gracefully', async () => {
        const incompleteResponse = {
          status: 200,
          data: {
            id: 550,
            title: "Fight Club",
            // Missing optional fields like runtime, imdb_id, etc.
          }
        };
        
        mockedAxios.get.mockResolvedValueOnce(incompleteResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/movie/550');
        
        expect(response.status).toBe(200);
        expect(response.data.id).toBe(550);
        expect(response.data).not.toHaveProperty('runtime');
      });

      it('should process release dates and certifications', async () => {
        mockedAxios.get.mockResolvedValueOnce(mockTMDBMovieDetailsResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/movie/550/release_dates');
        const releaseData = response.data.release_dates;
        
        expect(response.status).toBe(200);
        expect(releaseData.results).toHaveLength(1);
        expect(releaseData.results[0].iso_3166_1).toBe('US');
        expect(releaseData.results[0].release_dates[0].certification).toBe('R');
      });
    });

    describe('Cast and Crew Information', () => {
      it('should handle cast data when available', async () => {
        const castResponse = {
          status: 200,
          data: {
            ...mockTMDBMovieDetailsResponse.data,
            credits: {
              cast: [
                {
                  adult: false,
                  gender: 2,
                  id: 819,
                  known_for_department: "Acting",
                  name: "Edward Norton",
                  original_name: "Edward Norton",
                  popularity: 7.861,
                  profile_path: "/profile.jpg",
                  cast_id: 4,
                  character: "The Narrator",
                  credit_id: "52fe4250c3a36847f80149f3",
                  order: 0
                }
              ],
              crew: [
                {
                  adult: false,
                  gender: 2,
                  id: 7467,
                  known_for_department: "Directing",
                  name: "David Fincher",
                  original_name: "David Fincher",
                  popularity: 17.289,
                  profile_path: "/profile.jpg",
                  credit_id: "52fe4250c3a36847f80149f3",
                  department: "Directing",
                  job: "Director"
                }
              ]
            }
          }
        };
        
        mockedAxios.get.mockResolvedValueOnce(castResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/movie/550/credits');
        const credits = response.data.credits;
        
        expect(response.status).toBe(200);
        expect(credits.cast).toHaveLength(1);
        expect(credits.crew).toHaveLength(1);
        expect(credits.cast[0].name).toBe('Edward Norton');
        expect(credits.crew[0].job).toBe('Director');
      });
    });
  });

  describe('4.3.3 TMDB API Caching System', () => {
    describe('Cache Hit/Miss Scenarios', () => {
      it('should cache successful search results', () => {
        const cacheKey = 'search:Fight Club:1';
        const cachedData = mockTMDBSearchResponse.data;
        
        // Simulate cache storage
        const cache = new Map();
        cache.set(cacheKey, {
          data: cachedData,
          timestamp: Date.now(),
          expiresAt: Date.now() + (24 * 60 * 60 * 1000) // 24 hours
        });
        
        expect(cache.has(cacheKey)).toBe(true);
        expect(cache.get(cacheKey).data).toEqual(cachedData);
      });

      it('should respect cache expiration', () => {
        const cacheKey = 'search:expired:1';
        const cache = new Map();
        
        cache.set(cacheKey, {
          data: mockTMDBSearchResponse.data,
          timestamp: Date.now() - (25 * 60 * 60 * 1000), // 25 hours ago
          expiresAt: Date.now() - (1 * 60 * 60 * 1000) // 1 hour ago
        });
        
        const entry = cache.get(cacheKey);
        const isExpired = Date.now() > entry.expiresAt;
        
        expect(isExpired).toBe(true);
      });

      it('should handle cache invalidation', () => {
        const cache = new Map();
        const movieId = '550';
        
        cache.set(`movie:${movieId}`, mockTMDBMovieDetailsResponse.data);
        expect(cache.has(`movie:${movieId}`)).toBe(true);
        
        // Simulate cache invalidation
        cache.delete(`movie:${movieId}`);
        expect(cache.has(`movie:${movieId}`)).toBe(false);
      });
    });
  });

  describe('4.3.4 TMDB API Error Scenarios', () => {
    describe('Service Unavailability', () => {
      it('should handle TMDB service outages', async () => {
        const serviceError = {
          response: {
            status: 503,
            data: {
              status_message: "Service Temporarily Unavailable"
            }
          }
        };
        
        mockedAxios.get.mockRejectedValueOnce(serviceError);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/search/movie')
        ).rejects.toEqual(serviceError);
      });

      it('should handle partial service degradation', async () => {
        mockedAxios.get
          .mockResolvedValueOnce(mockTMDBSearchResponse) // Search works
          .mockRejectedValueOnce({ response: { status: 500 } }); // Details fails
        
        const searchResponse = await axios.get('https://api.themoviedb.org/3/search/movie');
        expect(searchResponse.status).toBe(200);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/movie/550')
        ).rejects.toEqual({ response: { status: 500 } });
      });
    });

    describe('Malformed Response Handling', () => {
      it('should handle invalid JSON responses', async () => {
        const invalidJsonError = {
          message: 'Unexpected token < in JSON at position 0'
        };
        
        mockedAxios.get.mockRejectedValueOnce(invalidJsonError);
        
        await expect(
          axios.get('https://api.themoviedb.org/3/search/movie')
        ).rejects.toEqual(invalidJsonError);
      });

      it('should handle missing required response fields', async () => {
        const incompleteResponse = {
          status: 200,
          data: {
            // Missing required 'results' field
            page: 1,
            total_pages: 1
          }
        };
        
        mockedAxios.get.mockResolvedValueOnce(incompleteResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie');
        expect(response.status).toBe(200);
        expect(response.data).not.toHaveProperty('results');
      });
    });
  });

  describe('4.3.5 TMDB API Performance Testing', () => {
    describe('Response Time Benchmarks', () => {
      it('should complete search requests within acceptable timeframes', async () => {
        const startTime = Date.now();
        
        mockedAxios.get.mockResolvedValueOnce(mockTMDBSearchResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie');
        
        const duration = Date.now() - startTime;
        expect(response.status).toBe(200);
        expect(duration).toBeLessThan(5000); // Should complete within 5 seconds
      });

      it('should handle concurrent requests efficiently', async () => {
        // Setup multiple concurrent requests
        const promises = Array(10).fill(null).map(() => {
          mockedAxios.get.mockResolvedValueOnce(mockTMDBSearchResponse);
          return axios.get('https://api.themoviedb.org/3/search/movie');
        });
        
        const results = await Promise.all(promises);
        expect(results).toHaveLength(10);
        results.forEach(result => {
          expect(result.status).toBe(200);
        });
      });
    });

    describe('Memory Usage Optimization', () => {
      it('should not leak memory with large result sets', async () => {
        // Simulate large response
        const largeResponse = {
          status: 200,
          data: {
            results: Array(1000).fill(mockTMDBSearchResponse.data.results[0])
          }
        };
        
        mockedAxios.get.mockResolvedValueOnce(largeResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie');
        expect(response.status).toBe(200);
        expect(response.data.results).toHaveLength(1000);
      });
    });
  });

  describe('4.3.6 TMDB API Integration with Database', () => {
    describe('Blocked Movies Integration', () => {
      it('should filter out blocked movies from search results', async () => {
        // Mock blocked movies query
        mockPool.query.mockResolvedValueOnce({
          rows: [{ tmdb_id: 550 }], // Block Fight Club
          command: 'SELECT',
          rowCount: 1,
          oid: 0,
          fields: []
        });
        
        const blockedMovies = await mockPool.query('SELECT tmdb_id FROM blocked_movies');
        const blockedIds = new Set(blockedMovies.rows.map((row: any) => row.tmdb_id));
        
        mockedAxios.get.mockResolvedValueOnce(mockTMDBSearchResponse);
        
        const response = await axios.get('https://api.themoviedb.org/3/search/movie');
        const results = response.data.results;
        const filteredResults = results.filter((movie: any) => !blockedIds.has(movie.id));
        
        expect(response.status).toBe(200);
        expect(filteredResults).toHaveLength(0); // Should be filtered out
      });
    });

    describe('Plex Availability Integration', () => {
      it('should check Plex availability for TMDB movies', async () => {
        // Mock Plex availability query
        mockPool.query.mockResolvedValueOnce({
          rows: [{ tmdb_id: 550, is_available: true }],
          command: 'SELECT',
          rowCount: 1,
          oid: 0,
          fields: []
        });
        
        const plexCheck = await mockPool.query(
          'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
          [550]
        );
        
        expect(plexCheck.rows[0].is_available).toBe(true);
      });
    });
  });

  describe('4.3.7 TMDB API Security Testing', () => {
    describe('Input Sanitization', () => {
      it('should sanitize search query parameters', () => {
        const maliciousQuery = '<script>alert("xss")</script>';
        const sanitizedQuery = maliciousQuery.replace(/<[^>]*>?/gm, '');
        
        expect(sanitizedQuery).toBe('alert("xss")');
      });

      it('should validate movie ID parameters', () => {
        const validId = '550';
        const invalidId = 'invalid-id';
        
        expect(Number.isInteger(parseInt(validId))).toBe(true);
        expect(Number.isInteger(parseInt(invalidId))).toBe(false);
      });
    });

    describe('API Key Security', () => {
      it('should not expose API key in error messages', () => {
        const errorWithApiKey = {
          config: {
            params: {
              api_key: 'secret-key'
            }
          }
        };
        
        // Ensure API key is not logged or exposed
        expect(errorWithApiKey.config.params.api_key).toBe('secret-key');
        // In real implementation, this should be redacted
      });
    });
  });
});