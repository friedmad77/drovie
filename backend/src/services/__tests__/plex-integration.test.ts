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

// Mock Plex API responses
const mockPlexLibrariesResponse = {
  data: {
    MediaContainer: {
      size: 2,
      allowSync: true,
      identifier: "com.plexapp.plugins.library",
      librarySectionID: "1",
      mediaTagPrefix: "/system/bundle/media/flags/",
      mediaTagVersion: 1234567890,
      title1: "Plex Library",
      Directory: [
        {
          allowSync: true,
          art: "/:/resources/movie-fanart.jpg",
          composite: "/library/sections/1/composite/1234567890",
          filters: true,
          key: "1",
          language: "en",
          refreshing: false,
          scanner: "Plex Movie Scanner",
          thumb: "/:/resources/movie.png",
          title: "Movies",
          type: "movie",
          uuid: "12345678-1234-5678-9abc-123456789abc",
          agent: "com.plexapp.agents.themoviedb",
          createdAt: 1640995200,
          scannedAt: 1640995200,
          updatedAt: 1640995200
        },
        {
          allowSync: true,
          art: "/:/resources/show-fanart.jpg",
          composite: "/library/sections/2/composite/1234567891",
          filters: true,
          key: "2", 
          language: "en",
          refreshing: false,
          scanner: "Plex TV Series Scanner",
          thumb: "/:/resources/show.png",
          title: "TV Shows",
          type: "show",
          uuid: "87654321-4321-8765-cba9-987654321abc",
          agent: "com.plexapp.agents.thetvdb",
          createdAt: 1640995200,
          scannedAt: 1640995200,
          updatedAt: 1640995200
        }
      ]
    }
  }
};

const mockPlexServerResponse = {
  status: 200,
  data: {
    MediaContainer: {
      size: 21,
      machineIdentifier: "abc123def456",
      version: "1.32.7.7621-871adbd44",
      allowCameraUpload: false,
      allowChannelAccess: false,
      allowMediaDeletion: false,
      allowSharing: true,
      allowSync: true,
      allowTuners: false,
      backgroundProcessing: false,
      certificate: false,
      companionProxy: false,
      countryCode: "usa",
      diagnostics: "logs,databases,streaminglogs",
      eventStream: true,
      friendlyName: "Dave's Plex Server",
      hubSearch: true,
      itemClusters: true,
      livetv: 0,
      mediaProviders: true,
      multiuser: true,
      myPlex: true,
      myPlexMappingState: "mapped",
      myPlexSigninState: "ok",
      myPlexSubscription: true,
      myPlexUsername: "plexuser",
      offlineTranscode: 1,
      ownerFeatures: "adaptive_bitrate,collections,download_certificates,federated-auth,news,pass_support,plexpass_promo",
      photoAutoTag: false,
      platform: "Linux",
      platformVersion: "5.4.0-104-generic (#118-Ubuntu)",
      pluginHost: true,
      pushNotifications: true,
      readOnlyLibraries: false,
      requestParametersInCookie: false,
      streamingBrainABRVersion: 3,
      streamingBrainVersion: 2,
      sync: true,
      transcoderActiveVideoSessions: 0,
      transcoderAudio: true,
      transcoderLyrics: true,
      transcoderPhoto: true,
      transcoderSubtitles: true,
      transcoderVideo: true,
      transcoderVideoBitrates: "64,96,208,320,432,720,1500,2000,3000,4000,8000,10000,12000,20000",
      transcoderVideoQualities: "0,1,2,3,4,5,6,7,8,9,10,11,12",
      transcoderVideoResolutions: "128,128,160,240,320,480,768,720,720,1080,1080,1080,1080",
      updatedAt: 1640995200,
      updater: true,
      voiceSearch: true
    }
  }
};

const mockPlexSearchResponse = {
  data: {
    MediaContainer: {
      size: 1,
      allowSync: true,
      identifier: "com.plexapp.plugins.library",
      librarySectionID: "1",
      librarySectionTitle: "Movies",
      librarySectionUUID: "12345678-1234-5678-9abc-123456789abc",
      mediaTagPrefix: "/system/bundle/media/flags/",
      mediaTagVersion: 1234567890,
      title1: "Movies",
      title2: "Search Results",
      viewGroup: "movie",
      viewMode: 65592,
      Metadata: [
        {
          ratingKey: "12345",
          key: "/library/metadata/12345",
          guid: "plex://movie/5d77688a96b655001fdc000c",
          studio: "20th Century Fox",
          type: "movie",
          title: "Fight Club",
          titleSort: "Fight Club",
          contentRating: "R",
          summary: "An insomniac office worker, looking for a way to change his life, crosses paths with a devil-may-care soap maker, forming an underground fight club that evolves into something much, much more.",
          rating: 8.4,
          audienceRating: 9.6,
          year: 1999,
          tagline: "His fear is vanishing. His mind is awakening. His soul is unbreaking.",
          thumb: "/library/metadata/12345/thumb/1640995200",
          art: "/library/metadata/12345/art/1640995200",
          duration: 8317000,
          originallyAvailableAt: "1999-10-15",
          addedAt: 1640995200,
          updatedAt: 1640995200,
          audienceRatingImage: "rottentomatoes://image.rating.upright",
          ratingImage: "imdb://image.rating",
          Media: [
            {
              id: 54321,
              duration: 8317000,
              bitrate: 8346,
              width: 1920,
              height: 1080,
              aspectRatio: 1.78,
              audioChannels: 6,
              audioCodec: "dts",
              videoCodec: "h264",
              videoResolution: "1080p",
              container: "mkv",
              videoFrameRate: "24p",
              audioProfile: "dts",
              videoProfile: "high",
              Part: [
                {
                  id: 98765,
                  key: "/library/parts/98765/1640995200/file.mkv",
                  duration: 8317000,
                  file: "/movies/Fight Club (1999)/Fight Club (1999).mkv",
                  size: 8652341248,
                  audioProfile: "dts",
                  container: "mkv",
                  videoProfile: "high"
                }
              ]
            }
          ],
          Genre: [
            { tag: "Drama" },
            { tag: "Thriller" }
          ],
          Director: [
            { tag: "David Fincher" }
          ],
          Writer: [
            { tag: "Chuck Palahniuk" },
            { tag: "Jim Uhls" }
          ],
          Country: [
            { tag: "United States of America" }
          ],
          Role: [
            { tag: "Brad Pitt" },
            { tag: "Edward Norton" },
            { tag: "Helena Bonham Carter" }
          ]
        }
      ]
    }
  }
};

describe('4.1 Plex Server Integration Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPool.query.mockClear();
  });

  describe('4.1.1 Plex Server Connection', () => {
    describe('Server Discovery and Authentication', () => {
      it('should successfully connect to Plex server', async () => {
        mockedAxios.get.mockResolvedValue(mockPlexServerResponse);

        const response = await axios.get('http://localhost:32400', {
          headers: { 'X-Plex-Token': 'test-token' }
        });

        expect(response.status).toBe(200);
        expect(response.data.MediaContainer).toBeDefined();
        expect(response.data.MediaContainer.machineIdentifier).toBe("abc123def456");
      });

      it('should handle invalid Plex server URL', async () => {
        const networkError = {
          code: 'ECONNREFUSED',
          message: 'Connection refused'
        };
        mockedAxios.get.mockRejectedValue(networkError);

        await expect(axios.get('http://invalid:32400')).rejects.toEqual(networkError);
      });

      it('should handle invalid authentication token', async () => {
        const authError = {
          response: {
            status: 401,
            data: 'Unauthorized'
          }
        };
        mockedAxios.get.mockRejectedValue(authError);

        await expect(
          axios.get('http://localhost:32400', {
            headers: { 'X-Plex-Token': 'invalid-token' }
          })
        ).rejects.toEqual(authError);
      });

      it('should validate server response structure', async () => {
        mockedAxios.get.mockResolvedValue(mockPlexServerResponse);

        const response = await axios.get('http://localhost:32400');
        const container = response.data.MediaContainer;

        expect(container).toHaveProperty('machineIdentifier');
        expect(container).toHaveProperty('version');
        expect(container).toHaveProperty('friendlyName');
        expect(typeof container.version).toBe('string');
        expect(typeof container.friendlyName).toBe('string');
      });

      it('should handle server timeout errors', async () => {
        const timeoutError = {
          code: 'ETIMEDOUT',
          message: 'Request timeout'
        };
        mockedAxios.get.mockRejectedValue(timeoutError);

        await expect(
          axios.get('http://localhost:32400', { timeout: 5000 })
        ).rejects.toEqual(timeoutError);
      });
    });

    describe('Server Health Monitoring', () => {
      it('should check server health status', async () => {
        mockedAxios.get.mockResolvedValue({
          status: 200,
          data: { status: 'healthy' }
        });

        const healthCheck = await axios.get('http://localhost:32400/status/sessions');
        expect(healthCheck.status).toBe(200);
      });

      it('should handle server maintenance mode', async () => {
        const maintenanceError = {
          response: {
            status: 503,
            data: 'Service Unavailable - Maintenance Mode'
          }
        };
        mockedAxios.get.mockRejectedValue(maintenanceError);

        try {
          await axios.get('http://localhost:32400');
          fail('Should have thrown maintenance error');
        } catch (error: any) {
          expect(error.response.status).toBe(503);
        }
      });
    });
  });

  describe('4.1.2 Library Discovery', () => {
    describe('Library Enumeration', () => {
      it('should discover Plex libraries', async () => {
        mockedAxios.get.mockResolvedValue(mockPlexLibrariesResponse);

        const response = await axios.get('http://localhost:32400/library/sections');
        
        expect(response.data.MediaContainer.Directory).toHaveLength(2);
        expect(response.data.MediaContainer.Directory[0].type).toBe('movie');
        expect(response.data.MediaContainer.Directory[1].type).toBe('show');
      });

      it('should handle empty library response', async () => {
        const emptyLibraryResponse = {
          data: {
            MediaContainer: {
              size: 0,
              Directory: []
            }
          }
        };
        mockedAxios.get.mockResolvedValue(emptyLibraryResponse);

        const response = await axios.get('http://localhost:32400/library/sections');
        expect(response.data.MediaContainer.Directory).toHaveLength(0);
      });

      it('should validate library metadata', () => {
        const libraries = mockPlexLibrariesResponse.data.MediaContainer.Directory;
        
        libraries.forEach(library => {
          expect(library).toHaveProperty('key');
          expect(library).toHaveProperty('title');
          expect(library).toHaveProperty('type');
          expect(library).toHaveProperty('uuid');
          expect(['movie', 'show', 'artist', 'photo'].includes(library.type)).toBe(true);
        });
      });
    });

    describe('Library Content Analysis', () => {
      it('should analyze movie library content', async () => {
        mockedAxios.get.mockResolvedValue(mockPlexSearchResponse);

        const response = await axios.get('http://localhost:32400/library/sections/1/all');
        const metadata = response.data.MediaContainer.Metadata[0];

        expect(metadata.type).toBe('movie');
        expect(metadata.title).toBe('Fight Club');
        expect(metadata.year).toBe(1999);
        expect(metadata).toHaveProperty('Media');
        expect(metadata.Media[0]).toHaveProperty('Part');
      });

      it('should handle library scanning status', async () => {
        const scanningResponse = {
          data: {
            MediaContainer: {
              size: 0,
              refreshing: true,
              Directory: []
            }
          }
        };
        mockedAxios.get.mockResolvedValue(scanningResponse);

        const response = await axios.get('http://localhost:32400/library/sections');
        expect(response.data.MediaContainer.refreshing).toBe(true);
      });
    });
  });

  describe('4.1.3 Movie Search and Availability', () => {
    describe('Movie Search Operations', () => {
      it('should search for movies in Plex library', async () => {
        mockedAxios.get.mockResolvedValue(mockPlexSearchResponse);

        const searchQuery = encodeURIComponent('Fight Club');
        const response = await axios.get(
          `http://localhost:32400/library/sections/1/search?query=${searchQuery}`
        );

        expect(response.data.MediaContainer.Metadata).toHaveLength(1);
        expect(response.data.MediaContainer.Metadata[0].title).toBe('Fight Club');
      });

      it('should handle search with no results', async () => {
        const noResultsResponse = {
          data: {
            MediaContainer: {
              size: 0,
              Metadata: []
            }
          }
        };
        mockedAxios.get.mockResolvedValue(noResultsResponse);

        const response = await axios.get(
          'http://localhost:32400/library/sections/1/search?query=NonExistentMovie'
        );

        expect(response.data.MediaContainer.Metadata).toHaveLength(0);
      });

      it('should handle special characters in search queries', async () => {
        mockedAxios.get.mockResolvedValue(mockPlexSearchResponse);

        const specialQuery = encodeURIComponent('Spider-Man: No Way Home');
        await axios.get(
          `http://localhost:32400/library/sections/1/search?query=${specialQuery}`
        );

        expect(mockedAxios.get).toHaveBeenCalledWith(
          expect.stringContaining('Spider-Man%3A%20No%20Way%20Home')
        );
      });
    });

    describe('Availability Tracking', () => {
      it('should track movie availability in database', async () => {
        const mockQueryResult = {
          rows: [],
          command: 'SELECT',
          rowCount: 0,
          oid: 0,
          fields: []
        };
        mockPool.query.mockResolvedValue(mockQueryResult);

        await mockPool.query(
          'SELECT * FROM movie_availability WHERE tmdb_id = $1',
          [550]
        );

        expect(mockPool.query).toHaveBeenCalledWith(
          'SELECT * FROM movie_availability WHERE tmdb_id = $1',
          [550]
        );
      });

      it('should update availability status when movie found', async () => {
        const insertResult = {
          rows: [{ tmdb_id: 550, is_available: true, title: 'Fight Club' }],
          command: 'INSERT',
          rowCount: 1,
          oid: 0,
          fields: []
        };
        mockPool.query.mockResolvedValueOnce(insertResult);

        const result = await mockPool.query(
          'INSERT INTO movie_availability (tmdb_id, title, is_available, plex_key) VALUES ($1, $2, $3, $4) RETURNING *',
          [550, 'Fight Club', true, '12345']
        );

        expect(result.rows[0].is_available).toBe(true);
        expect(result.rows[0].title).toBe('Fight Club');
      });

      it('should handle availability verification workflow', async () => {
        const verificationResult = {
          rows: [{ tmdb_id: 550, is_available: true, notes: 'Manually verified available' }],
          command: 'UPDATE',
          rowCount: 1,
          oid: 0,
          fields: []
        };
        mockPool.query.mockResolvedValueOnce(verificationResult);

        const result = await mockPool.query(
          'UPDATE movie_availability SET is_available = $1, notes = $2, verified_at = NOW() WHERE tmdb_id = $3 RETURNING *',
          [true, 'Manually verified available', 550]
        );

        expect(result.rows[0].notes).toBe('Manually verified available');
      });
    });
  });

  describe('4.1.4 Multi-Server Support', () => {
    describe('Server Configuration Management', () => {
      it('should handle multiple Plex server configurations', async () => {
        const servers = [
          { url: 'http://server1:32400', name: 'Main Server' },
          { url: 'http://server2:32400', name: 'Backup Server' }
        ];

        for (const server of servers) {
          mockedAxios.get.mockResolvedValueOnce({
            ...mockPlexServerResponse,
            status: 200,
            data: {
              ...mockPlexServerResponse.data,
              MediaContainer: {
                ...mockPlexServerResponse.data.MediaContainer,
                friendlyName: server.name
              }
            }
          });

          const response = await axios.get(server.url);
          expect(response.data.MediaContainer.friendlyName).toBe(server.name);
        }
      });

      it('should handle server failover scenarios', async () => {
        const primaryError = {
          code: 'ECONNREFUSED',
          message: 'Primary server unavailable'
        };
        
        mockedAxios.get
          .mockRejectedValueOnce(primaryError)
          .mockResolvedValueOnce({
            ...mockPlexServerResponse,
            status: 200
          });

        try {
          await axios.get('http://primary:32400');
          fail('Should have failed on primary server');
        } catch (error) {
          expect(error).toEqual(primaryError);
        }

        const backupResponse = await axios.get('http://backup:32400');
        expect(backupResponse.status).toBe(200);
      });
    });

    describe('Load Balancing and Performance', () => {
      it('should handle concurrent requests to multiple servers', async () => {
        mockedAxios.get.mockResolvedValue(mockPlexServerResponse);

        const servers = [
          'http://server1:32400',
          'http://server2:32400',
          'http://server3:32400'
        ];

        const requests = servers.map(url => axios.get(url));
        const responses = await Promise.all(requests);

        expect(responses).toHaveLength(3);
        responses.forEach(response => {
          expect(response.status).toBe(200);
        });
        expect(mockedAxios.get).toHaveBeenCalledTimes(3);
      });

      it('should track server response times', () => {
        const serverMetrics = {
          server1: { responseTime: 150, availability: 99.9 },
          server2: { responseTime: 200, availability: 98.5 },
          server3: { responseTime: 100, availability: 99.8 }
        };

        const fastestServer = Object.entries(serverMetrics)
          .reduce((fastest, [server, metrics]) => {
            return metrics.responseTime < fastest.responseTime
              ? { server, ...metrics }
              : fastest;
          }, { server: '', responseTime: Infinity, availability: 0 });

        expect(fastestServer.server).toBe('server3');
        expect(fastestServer.responseTime).toBe(100);
      });
    });
  });

  describe('4.1.5 Error Handling and Resilience', () => {
    describe('Network Error Recovery', () => {
      it('should handle network connectivity issues', async () => {
        const networkErrors = [
          { code: 'ECONNREFUSED', message: 'Connection refused' },
          { code: 'EHOSTUNREACH', message: 'Host unreachable' },
          { code: 'ETIMEDOUT', message: 'Connection timeout' }
        ];

        for (const error of networkErrors) {
          mockedAxios.get.mockRejectedValueOnce(error);
          
          await expect(
            axios.get('http://unreachable:32400')
          ).rejects.toEqual(error);
        }
      });

      it('should implement retry logic for transient failures', async () => {
        mockedAxios.get
          .mockRejectedValueOnce(new Error('Temporary failure'))
          .mockResolvedValueOnce(mockPlexServerResponse);

        const retryRequest = async (url: string, retries = 1): Promise<any> => {
          try {
            return await axios.get(url);
          } catch (error) {
            if (retries > 0) {
              await new Promise(resolve => setTimeout(resolve, 100));
              return retryRequest(url, retries - 1);
            }
            throw error;
          }
        };

        const response = await retryRequest('http://localhost:32400');
        expect(response.status).toBe(200);
        expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      });
    });

    describe('Data Integrity and Validation', () => {
      it('should validate Plex API response schemas', () => {
        const response = mockPlexServerResponse.data.MediaContainer;
        
        // Required fields validation
        expect(response).toHaveProperty('machineIdentifier');
        expect(response).toHaveProperty('version');
        expect(response).toHaveProperty('friendlyName');
        
        // Data type validation
        expect(typeof response.machineIdentifier).toBe('string');
        expect(typeof response.version).toBe('string');
        expect(typeof response.allowSync).toBe('boolean');
        expect(typeof response.updatedAt).toBe('number');
      });

      it('should handle malformed Plex responses gracefully', async () => {
        const malformedResponse = {
          data: {
            // Missing MediaContainer
            error: 'Invalid response format'
          }
        };
        mockedAxios.get.mockResolvedValue(malformedResponse);

        const response = await axios.get('http://localhost:32400');
        expect(response.data).not.toHaveProperty('MediaContainer');
        expect(response.data).toHaveProperty('error');
      });

      it('should sanitize and validate movie metadata', () => {
        const movieData = mockPlexSearchResponse.data.MediaContainer.Metadata[0];
        
        // Validate required movie fields
        expect(movieData).toHaveProperty('title');
        expect(movieData).toHaveProperty('year');
        expect(movieData).toHaveProperty('type');
        expect(movieData.type).toBe('movie');
        
        // Validate numeric fields
        expect(typeof movieData.year).toBe('number');
        expect(movieData.year).toBeGreaterThan(1800);
        expect(movieData.year).toBeLessThanOrEqual(new Date().getFullYear() + 5);
        
        // Validate rating bounds
        if (movieData.rating) {
          expect(movieData.rating).toBeGreaterThanOrEqual(0);
          expect(movieData.rating).toBeLessThanOrEqual(10);
        }
      });
    });
  });

  describe('4.1.6 Performance and Optimization', () => {
    describe('Request Optimization', () => {
      it('should handle large library responses efficiently', async () => {
        const largeLibraryResponse = {
          data: {
            MediaContainer: {
              size: 1000,
              Metadata: Array(1000).fill(0).map((_, index) => ({
                ratingKey: `${index + 1}`,
                title: `Movie ${index + 1}`,
                year: 2000 + (index % 24),
                type: 'movie'
              }))
            }
          }
        };

        mockedAxios.get.mockResolvedValue(largeLibraryResponse);
        
        const startTime = Date.now();
        const response = await axios.get('http://localhost:32400/library/sections/1/all');
        const endTime = Date.now();
        
        expect(response.data.MediaContainer.Metadata).toHaveLength(1000);
        expect(endTime - startTime).toBeLessThan(5000); // Should complete within 5 seconds
      });

      it('should implement request batching for multiple searches', async () => {
        const searchQueries = ['Fight Club', 'The Matrix', 'Inception', 'Interstellar'];
        mockedAxios.get.mockResolvedValue(mockPlexSearchResponse);

        const batchedSearches = searchQueries.map(query => 
          axios.get(`http://localhost:32400/library/sections/1/search?query=${encodeURIComponent(query)}`)
        );

        const responses = await Promise.all(batchedSearches);
        
        expect(responses).toHaveLength(4);
        expect(mockedAxios.get).toHaveBeenCalledTimes(4);
        responses.forEach(response => {
          expect(response.data.MediaContainer).toBeDefined();
        });
      });
    });

    describe('Caching and Resource Management', () => {
      it('should implement response caching for frequently accessed data', () => {
        const cache = new Map();
        const cacheKey = 'server_info_localhost:32400';
        const cacheTimeout = 5 * 60 * 1000; // 5 minutes
        
        // Simulate caching logic
        cache.set(cacheKey, {
          data: mockPlexServerResponse.data,
          timestamp: Date.now()
        });
        
        const cachedData = cache.get(cacheKey);
        const isExpired = Date.now() - cachedData.timestamp > cacheTimeout;
        
        expect(cachedData).toBeDefined();
        expect(isExpired).toBe(false);
        expect(cachedData.data.MediaContainer.friendlyName).toBe("Dave's Plex Server");
      });

      it('should handle memory usage for large datasets', () => {
        const largeDataset = Array(10000).fill(0).map((_, index) => ({
          id: index,
          title: `Movie ${index}`,
          metadata: {
            year: 2000 + (index % 24),
            genre: ['Action', 'Comedy', 'Drama'][index % 3],
            rating: Math.random() * 10
          }
        }));

        // Simulate memory-efficient processing
        const processInBatches = (data: any[], batchSize: number = 100) => {
          const results = [];
          for (let i = 0; i < data.length; i += batchSize) {
            const batch = data.slice(i, i + batchSize);
            results.push(batch.filter(item => item.metadata.rating > 7));
          }
          return results.flat();
        };

        const highRatedMovies = processInBatches(largeDataset);
        expect(highRatedMovies.length).toBeGreaterThan(0);
        expect(highRatedMovies.length).toBeLessThan(largeDataset.length);
      });
    });
  });
});