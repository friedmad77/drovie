/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  })),
}));
jest.mock('../tasteProfileBuilder', () => ({
  __esModule: true,
  default: {
    buildStructuredProfile: jest.fn(),
    getDailyStructuredProfile: jest.fn(),
    getFreshStructuredProfile: jest.fn(),
  },
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() },
}));
jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: {
    sendTasteProfileUpdatedNotification: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockMessagesCreate = jest.fn();
class MockAnthropic {
  messages = { create: mockMessagesCreate };
  constructor(_opts: unknown) { /* noop */ }
}
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: MockAnthropic,
}));

import { pool } from '../../../../shared/database/db';
import tasteProfileBuilder from '../tasteProfileBuilder';
import settingsService from '../../../admin/services/settingsService';
import pushNotificationService from '../../../external-services/services/pushNotificationService';
import tasteSummaryService, {
  MIN_SIGNALS_FOR_GENERATION,
  REGEN_DEBOUNCE_MS,
} from '../tasteSummaryService';

const mockedQuery = pool.query as jest.Mock;
// generateAndPersist must build fresh, never read the 1-day cache (PLX-358).
const mockedBuilder = tasteProfileBuilder.getFreshStructuredProfile as jest.Mock;
const mockedDailyBuilder = tasteProfileBuilder.getDailyStructuredProfile as jest.Mock;
const mockedGetSetting = settingsService.getSetting as jest.Mock;
const mockedSendTasteProfilePush = pushNotificationService.sendTasteProfileUpdatedNotification as jest.Mock;

const makeProfile = (overrides = {}) => ({
  signalCount: MIN_SIGNALS_FOR_GENERATION,
  firstSignalAt: new Date().toISOString(),
  lastSignalAt: new Date().toISOString(),
  topGenres: [],
  topPeople: [],
  recentLoves: [{ tmdbId: 550, mediaType: 'movie', title: 'Fight Club', year: 1999, posterPath: '/fc.jpg', genreIds: [18] }],
  topLikes: [],
  skips: [],
  decadeHistogram: [],
  positiveSignalCount: MIN_SIGNALS_FOR_GENERATION,
  negativeSignalCount: 0,
  ...overrides,
});

const makeAnthropicResponse = (text: string) => ({
  content: [{ type: 'text', text }],
  usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
});

describe('tasteSummaryService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetSetting.mockResolvedValue({ value: 'test-key' });
    mockedSendTasteProfilePush.mockResolvedValue(undefined);
    tasteSummaryService._clearInFlightForTests();
    tasteSummaryService.invalidateApiKeyCache();
  });

  describe('getCachedSummary', () => {
    it('returns null when no row exists', async () => {
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      const result = await tasteSummaryService.getCachedSummary(42);
      expect(result).toBeNull();
    });

    it('parses a stored row into the typed shape', async () => {
      const generatedAt = new Date('2026-04-01T12:00:00Z');
      mockedQuery.mockResolvedValueOnce({
        rows: [{
          summary_json: { headline: 'Eclectic', paragraphs: [], tone: 'curious' },
          structured_profile: { signalCount: 50 },
          signal_count_at_generation: 50,
          model_used: 'claude-haiku-4-5-20251001',
          generated_at: generatedAt,
          generation_duration_ms: 1500,
        }],
      });
      const result = await tasteSummaryService.getCachedSummary(42);
      expect(result).not.toBeNull();
      expect(result!.signalCountAtGeneration).toBe(50);
      expect(result!.generatedAt).toBe(generatedAt.toISOString());
      expect(result!.summary.headline).toBe('Eclectic');
    });
  });

  describe('shouldRegenerate', () => {
    it('returns false when below the minimum signal threshold', async () => {
      const result = await tasteSummaryService.shouldRegenerate(1, MIN_SIGNALS_FOR_GENERATION - 1);
      expect(result).toBe(false);
      expect(mockedQuery).not.toHaveBeenCalled();
    });

    it('returns true for a user above threshold with no cached row', async () => {
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      const result = await tasteSummaryService.shouldRegenerate(1, 20);
      expect(result).toBe(true);
    });

    it('returns false when the +10 delta has not been crossed', async () => {
      mockedQuery.mockResolvedValueOnce({
        rows: [{
          summary_json: { headline: '', paragraphs: [], tone: '' },
          structured_profile: {},
          signal_count_at_generation: 100,
          model_used: 'x', generated_at: new Date(), generation_duration_ms: 0,
        }],
      });
      const result = await tasteSummaryService.shouldRegenerate(1, 105);
      expect(result).toBe(false);
    });

    it('returns true once the +10 delta is crossed', async () => {
      mockedQuery.mockResolvedValueOnce({
        rows: [{
          summary_json: {}, structured_profile: {},
          signal_count_at_generation: 100,
          model_used: 'x', generated_at: new Date(), generation_duration_ms: 0,
        }],
      });
      const result = await tasteSummaryService.shouldRegenerate(1, 110);
      expect(result).toBe(true);
    });
  });

  describe('generateAndPersist', () => {
    it('returns null when below the minimum threshold (no Anthropic call)', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({ signalCount: 5 }));
      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result).toBeNull();
      expect(mockMessagesCreate).not.toHaveBeenCalled();
    });

    it('parses a valid response and writes to the DB', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'Cerebral and patient',
        paragraphs: [
          { text: 'You loved Fight Club.', referencedTmdbIds: [550] },
        ],
        tone: 'discerning',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] }); // INSERT

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result).not.toBeNull();
      expect(result!.summary.headline).toBe('Cerebral and patient');
      expect(result!.summary.paragraphs[0].referencedTmdbIds).toEqual([550]);
      expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
      const callArgs = mockMessagesCreate.mock.calls[0][0];
      expect(callArgs.model).toBe('claude-haiku-4-5-20251001');
    });

    it('strips markdown code fences if the model wraps JSON', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(
        '```json\n' + JSON.stringify({
          headline: 'X', paragraphs: [{ text: 'y', referencedTmdbIds: [] }], tone: 'z',
        }) + '\n```',
      ));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result?.summary.headline).toBe('X');
    });

    it('throws when Anthropic returns malformed JSON', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse('not even json'));

      await expect(tasteSummaryService.generateAndPersist(1)).rejects.toThrow();
    });

    it('recovers tmdbIds the LLM cites in *Title* prose but omits from referencedTmdbIds', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        recentLoves: [
          { tmdbId: 550, mediaType: 'movie', title: 'Fight Club', year: 1999, posterPath: '/a.jpg', genreIds: [18] },
          { tmdbId: 13,  mediaType: 'movie', title: 'Forrest Gump', year: 1994, posterPath: '/b.jpg', genreIds: [35] },
          { tmdbId: 27205, mediaType: 'movie', title: 'Inception', year: 2010, posterPath: '/c.jpg', genreIds: [28] },
        ],
        skips: [
          { tmdbId: 999, mediaType: 'movie', title: 'Cats', year: 2019, posterPath: '/d.jpg', genreIds: [10402] },
        ],
      }));
      // LLM cites three titles in prose but only includes one in referencedTmdbIds.
      // It also case-mismatches one ("inception"), which should still match.
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'Reflective and curious',
        paragraphs: [
          {
            text: 'You loved *Fight Club* and *Forrest Gump*, with detours into *inception*. You skipped *Cats*.',
            referencedTmdbIds: [550],
          },
        ],
        tone: 'discerning',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const ids = result!.summary.paragraphs[0].referencedTmdbIds.sort((a, b) => a - b);
      expect(ids).toEqual([13, 550, 999, 27205]);
    });

    it('leaves referencedTmdbIds untouched when no titles are cited in prose', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'Quietly observant',
        paragraphs: [
          { text: 'No emphasized titles here, just prose.', referencedTmdbIds: [550] },
        ],
        tone: 'discerning',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result!.summary.paragraphs[0].referencedTmdbIds).toEqual([550]);
    });

    it('wraps known actor names the LLM left unemphasized', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        recentLoves: [
          { tmdbId: 1, mediaType: 'movie', title: 'Caddyshack', year: 1980, posterPath: '/c.jpg', genreIds: [35] },
        ],
        topPeople: [
          { tmdbId: 9, name: 'Bill Murray', knownForDepartment: 'Acting' },
          { tmdbId: 10, name: 'Mel Brooks', knownForDepartment: 'Directing' },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          {
            // LLM emphasized Bill Murray but forgot Mel Brooks.
            text: 'You gravitate toward *Bill Murray* and the comic absurdism of Mel Brooks.',
            referencedTmdbIds: [],
          },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const text = result!.summary.paragraphs[0].text;
      // Already-wrapped name stays wrapped exactly once; unwrapped one gets wrapped.
      expect(text).toContain('*Bill Murray*');
      expect(text).toContain('*Mel Brooks*');
      // Sanity: no double-wrap (`**Name**`) introduced.
      expect(text).not.toContain('**');
    });

    it('does not wrap a surname when it is the second word of an unrelated full name', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        topPeople: [{ tmdbId: 9, name: 'Murray', knownForDepartment: 'Acting' }],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          { text: 'Andy Murray won Wimbledon that year.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result!.summary.paragraphs[0].text).toBe('Andy Murray won Wimbledon that year.');
    });

    it('handles apostrophes and adjacent *Title* emphases without breaking', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        recentLoves: [
          { tmdbId: 100, mediaType: 'movie', title: "Don't Look Up", year: 2021, posterPath: '/a.jpg', genreIds: [] },
          { tmdbId: 101, mediaType: 'movie', title: 'Up', year: 2009, posterPath: '/b.jpg', genreIds: [] },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          { text: 'You loved *Don\'t Look Up* and *Up*.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const ids = result!.summary.paragraphs[0].referencedTmdbIds.sort((a, b) => a - b);
      expect(ids).toEqual([100, 101]);
    });

    it('bakes referencedTitles (tmdbId + title + posterPath) into each paragraph', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        recentLoves: [
          { tmdbId: 278,   mediaType: 'movie', title: 'The Shawshank Redemption', year: 1994, posterPath: '/a.jpg', genreIds: [18] },
          { tmdbId: 27205, mediaType: 'movie', title: 'Inception',                year: 2010, posterPath: '/b.jpg', genreIds: [28] },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          { text: 'You loved *The Shawshank Redemption* and *Inception*.', referencedTmdbIds: [278, 27205] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const para = result!.summary.paragraphs[0];
      expect(para.referencedTitles).toEqual([
        { tmdbId: 278,   title: 'The Shawshank Redemption', mediaType: 'movie', posterPath: '/a.jpg' },
        { tmdbId: 27205, title: 'Inception',                mediaType: 'movie', posterPath: '/b.jpg' },
      ]);
    });

    it('wraps a surname when the canonical full name is in topPeople', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        topPeople: [
          { tmdbId: 1, name: 'Robert De Niro', knownForDepartment: 'Acting' },
          { tmdbId: 2, name: 'Edward Norton',  knownForDepartment: 'Acting' },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          { text: 'Your taste in actors — De Niro, Norton — reinforces this.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const text = result!.summary.paragraphs[0].text;
      expect(text).toContain('*De Niro*');
      expect(text).toContain('*Norton*');
      expect(text).not.toContain('**');
    });

    it('does not wrap an ambiguous surname when two known people share it', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        topPeople: [
          { tmdbId: 1, name: 'Bill Murray', knownForDepartment: 'Acting' },
          { tmdbId: 2, name: 'Andy Murray', knownForDepartment: 'Acting' },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          { text: 'You like Murray a lot.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      // Ambiguous: which Murray? Don't wrap.
      expect(result!.summary.paragraphs[0].text).toBe('You like Murray a lot.');
    });

    it('wraps a multi-word person name even when preceded by a capitalized-word + space', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        topPeople: [
          { tmdbId: 9, name: 'Steven Spielberg', knownForDepartment: 'Directing' },
          { tmdbId: 10, name: 'George Lucas',    knownForDepartment: 'Directing' },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          // Both names appear after a capitalized word ("And", "Both"). The
          // legacy lookbehind blanket-blocked any name in that position,
          // even multi-word full names — so neither got wrapped.
          { text: 'And Steven Spielberg looms large. Both Steven Spielberg and George Lucas shaped your DNA.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const text = result!.summary.paragraphs[0].text;
      expect(text).toContain('*Steven Spielberg*');
      expect(text).toContain('*George Lucas*');
      // Sanity: no double-wrap.
      expect(text).not.toContain('**');
    });

    it('does not match a person name when it is a prefix of a longer word', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        topPeople: [{ tmdbId: 9, name: 'Bill', knownForDepartment: 'Acting' }],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          { text: 'Your taste is up there on the billboard.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result!.summary.paragraphs[0].text).toBe('Your taste is up there on the billboard.');
    });

    it('parses inline *Title|tmdbId* and strips the |id from the persisted prose', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          {
            // New prompt contract: title carries its tmdbId inline.
            text: 'You loved *Inception|27205* and *The Matrix|603*.',
            referencedTmdbIds: [],
          },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const para = result!.summary.paragraphs[0];
      // Inline ids are folded into referencedTmdbIds.
      expect(para.referencedTmdbIds.sort((a, b) => a - b)).toEqual([603, 27205]);
      // Prose is rewritten to clean *Title* form so iOS / web clients
      // (which only know `*Title*`) stay unchanged.
      expect(para.text).toBe('You loved *Inception* and *The Matrix*.');
      expect(para.text).not.toMatch(/\|\d+/);
    });

    it('normalized fallback resolves "&" vs "and" mismatches between LLM prose and DB title', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        recentLoves: [
          { tmdbId: 11971, mediaType: 'movie', title: 'Planes, Trains & Automobiles', year: 1987, posterPath: '/a.jpg', genreIds: [35] },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          // LLM wrote "and" where the DB has "&", and dropped the inline id.
          { text: 'You loved *Planes, Trains and Automobiles*.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result!.summary.paragraphs[0].referencedTmdbIds).toEqual([11971]);
    });

    it('normalized fallback bridges leading "The" and trailing punctuation', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        recentLoves: [
          { tmdbId: 120, mediaType: 'movie', title: 'The Lord of the Rings: The Fellowship of the Ring', year: 2001, posterPath: '/a.jpg', genreIds: [] },
          { tmdbId: 200, mediaType: 'movie', title: "Schindler's List", year: 1993, posterPath: '/b.jpg', genreIds: [] },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          {
            // First strips leading "The"; second uses a curly apostrophe.
            text: 'You loved *Lord of the Rings: The Fellowship of the Ring* and *Schindler’s List*.',
            referencedTmdbIds: [],
          },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      const ids = result!.summary.paragraphs[0].referencedTmdbIds.sort((a, b) => a - b);
      expect(ids).toEqual([120, 200]);
    });

    it('inline id wins even when the title string would not normalize-match', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile({
        recentLoves: [
          { tmdbId: 42, mediaType: 'movie', title: 'Some Long Official Title', year: 2000, posterPath: '/a.jpg', genreIds: [] },
        ],
      }));
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          // The model abbreviated the title but kept the correct id inline.
          { text: 'You loved *Short Name|42*.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result!.summary.paragraphs[0].referencedTmdbIds).toEqual([42]);
      expect(result!.summary.paragraphs[0].text).toBe('You loved *Short Name*.');
    });

    it('ignores *Title* spans that don\'t match any input title (LLM hallucination guard)', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X',
        paragraphs: [
          { text: 'You also love *Some Movie We Never Sent*.', referencedTmdbIds: [] },
        ],
        tone: 'x',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      const result = await tasteSummaryService.generateAndPersist(1);
      expect(result!.summary.paragraphs[0].referencedTmdbIds).toEqual([]);
    });

    it('fires taste-profile push notification on successful regen', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'Calmly observant',
        paragraphs: [{ text: 'y', referencedTmdbIds: [] }],
        tone: 'z',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      await tasteSummaryService.generateAndPersist(42);
      expect(mockedSendTasteProfilePush).toHaveBeenCalledWith({ userId: 42, headline: 'Calmly observant' });
    });

    it('suppresses push when notifyUser=false (admin force-regen path)', async () => {
      mockedBuilder.mockResolvedValueOnce(makeProfile());
      mockMessagesCreate.mockResolvedValueOnce(makeAnthropicResponse(JSON.stringify({
        headline: 'X', paragraphs: [{ text: 'y', referencedTmdbIds: [] }], tone: 'z',
      })));
      mockedQuery.mockResolvedValueOnce({ rows: [] });

      await tasteSummaryService.generateAndPersist(42, { notifyUser: false });
      expect(mockedSendTasteProfilePush).not.toHaveBeenCalled();
    });
  });

  describe('scheduleBackgroundRegeneration', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      tasteSummaryService._clearInFlightForTests();
      jest.useRealTimers();
    });

    const respondTo = (signalCount: number, lastGeneratedAt: number | null) => {
      mockedQuery.mockImplementation(async (sql: string) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ n: signalCount }] };
        if (sql.includes('SELECT signal_count_at_generation')) {
          return { rows: lastGeneratedAt === null ? [] : [{ signal_count_at_generation: lastGeneratedAt }] };
        }
        return { rows: [] };
      });
    };

    it('does not call Anthropic when the api key setting is empty', async () => {
      mockedGetSetting.mockResolvedValue({ value: '' });
      tasteSummaryService.invalidateApiKeyCache();
      respondTo(100, null);
      tasteSummaryService.scheduleBackgroundRegeneration(1);
      await jest.advanceTimersByTimeAsync(REGEN_DEBOUNCE_MS);
      expect(mockMessagesCreate).not.toHaveBeenCalled();
    });

    it('waits for the quiet period before checking anything', async () => {
      respondTo(100, null);
      tasteSummaryService.scheduleBackgroundRegeneration(1);
      await jest.advanceTimersByTimeAsync(REGEN_DEBOUNCE_MS - 1);
      expect(mockedQuery).not.toHaveBeenCalled();
    });

    it('collapses a burst of signal writes into one generation and one push', async () => {
      respondTo(100, 20);
      mockedBuilder.mockResolvedValue(makeProfile({ signalCount: 100 }));
      mockMessagesCreate.mockResolvedValue(makeAnthropicResponse(JSON.stringify({
        headline: 'Burst', paragraphs: [{ text: 'p', referencedTmdbIds: [] }], tone: 'warm',
      })));

      // Thirty ratings, a couple of seconds apart: the Sharpen Your Picks shape.
      for (let i = 0; i < 30; i++) {
        tasteSummaryService.scheduleBackgroundRegeneration(1);
        await jest.advanceTimersByTimeAsync(2_000);
      }
      await jest.advanceTimersByTimeAsync(REGEN_DEBOUNCE_MS);

      expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
      expect(mockedSendTasteProfilePush).toHaveBeenCalledTimes(1);
    });

    it('stamps the live signal count, so the next write is not due again', async () => {
      respondTo(100, 20);
      mockedBuilder.mockResolvedValue(makeProfile({ signalCount: 100 }));
      mockMessagesCreate.mockResolvedValue(makeAnthropicResponse(JSON.stringify({
        headline: 'Live', paragraphs: [{ text: 'p', referencedTmdbIds: [] }], tone: 'warm',
      })));

      tasteSummaryService.scheduleBackgroundRegeneration(1);
      await jest.advanceTimersByTimeAsync(REGEN_DEBOUNCE_MS);

      expect(mockedDailyBuilder).not.toHaveBeenCalled();
      const insert = mockedQuery.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO user_taste_summaries'));
      expect(insert).toBeDefined();
      expect(insert![1][3]).toBe(100);
    });
  });
});
