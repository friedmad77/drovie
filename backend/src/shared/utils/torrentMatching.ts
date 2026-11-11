import * as fs from 'fs';
import * as path from 'path';

/**
 * Shared utility functions for torrent title matching
 * Used by both manual torrent search and automated availability checking
 */

// Helper function to write debug logs (works in both dev and production)
function writeDebugLog(data: Record<string, unknown>): void {
  try {
    // Use environment variable if set, otherwise default to .cursor/debug.log in current working directory
    // In production, set DEBUG_LOG_PATH=/path/to/plex-request-prod/.cursor/debug.log or similar
    const logPath = process.env.DEBUG_LOG_PATH || path.join(process.cwd(), '.cursor', 'debug.log');
    const logDir = path.dirname(logPath);
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
    fs.appendFileSync(logPath, JSON.stringify(data) + '\n');
  } catch {
    // Silently fail - don't break production if logging fails
  }
}

/**
 * Detailed match result interface for enhanced logging
 */
export interface MatchResult {
  matches: boolean;
  normalized: {
    torrent: string;
    expected: string;
  };
  yearCheck?: {
    torrentYear: number | null;
    expectedYear: number | null;
    withinTolerance: boolean;
  };
  patternMatched?: string;
  showAtStart?: boolean;
  episodeTitleMatch?: {
    checked: boolean;
    hasYear: boolean;
    wordsMatched?: number;
    totalWords?: number;
  };
  rejectionReason?: string;
}

/**
 * Normalize a title for comparison by removing punctuation and special characters
 */
function normalizeTitle(str: string): string {
  return collapseSingleLetterRuns(str.toLowerCase()
    // Replace common separators with spaces
    .replace(/[._\-–—:]/g, ' ')
    // Replace multiple spaces with single space
    .replace(/\s+/g, ' ')
    // Remove special characters except alphanumeric and spaces
    .replace(/[^a-z0-9\s]/g, '')
    .trim());
}

/**
 * Fuse runs of two or more single-letter words: "magnum p i" -> "magnum pi",
 * "s w a t" -> "swat". Release groups write a dotted initialism three ways
 * ("P.I.", "P I", "PI"), and without this "Magnum, P.I." never matched a
 * "Magnum PI 1980 S01" pack. Applied to both sides of every comparison, so it
 * is symmetric; a lone single letter ("a man in full") is left alone.
 */
function collapseSingleLetterRuns(normalized: string): string {
  return normalized.replace(/\b[a-z](?: [a-z]\b)+/g, run => run.replace(/ /g, ''));
}

/**
 * Search-query spellings of a show name for Jackett. Trackers tokenize "P.I."
 * as the words "P" and "I", so the name as stored only finds "P I" titles; the
 * collapsed variant ("Magnum PI") finds the rest. Returns just the name when
 * it contains no dotted initialism.
 */
export function showQueryVariants(showName: string): string[] {
  const dottedInitialism = /\b(?:[A-Za-z]\.\s?){2,}/g;
  if (!dottedInitialism.test(showName)) return [showName];
  const collapsed = showName
    .replace(dottedInitialism, initials => `${initials.replace(/[.\s]/g, '')} `)
    .replace(/,/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return collapsed !== showName ? [showName, collapsed] : [showName];
}

/**
 * Check if a show name matches in the torrent title strictly (with detailed match information)
 * This prevents "Robin Hood" from matching "The Robin Hood of El Dorado"
 *
 * Strategy: The show name must appear at the START of the torrent title
 * and be IMMEDIATELY followed by (no other title words in between):
 * - The show's actual year (if provided) - most accurate disambiguation
 * - Season/episode markers (s01, 1x01, season 1, etc.)
 * - ANY year (if show year not provided)
 * - Quality markers (1080p, 720p, etc.)
 * - Release types (bluray, web-dl, etc.)
 *
 * This is robust because TV show torrents almost always start with the show name.
 * Examples that match:
 *   - "Robin Hood S01E05" ✓
 *   - "Robin Hood 2006 S01E05" ✓ (if showYear is 2006)
 * Examples that don't match:
 *   - "Kevin Costner's The West S01E05 The Robin Hood of El Dorado" ✗ (Robin Hood not at start)
 *   - "Star Trek Discovery S01E05" ✗ (for show "Star Trek" - has extra word)
 *   - "Robin Hood 2024 S01E05" ✗ (if showYear is 2006 - wrong year)
 */
function matchesShowTitleDetailed(torrentTitle: string, showName: string, showYear?: number): MatchResult {
  const normalizedTitle = normalizeTitle(torrentTitle);
  const normalizedShow = normalizeTitle(showName);

  // Escape special regex characters in the show name
  const escapedShow = normalizedShow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Check if show name is at the start
  const showAtStart = normalizedTitle.startsWith(normalizedShow + ' ') || normalizedTitle === normalizedShow;

  // If we have the show's year, check for it specifically (most accurate)
  if (showYear) {
    // Extract any 4-digit year from the torrent title (checking specifically after show name)
    const yearMatch = normalizedTitle.match(new RegExp(`^${escapedShow}\\s+(\\d{4})`, 'i'));

    if (yearMatch) {
      // Torrent has a year right after the show name
      const torrentYear = parseInt(yearMatch[1]);
      const yearDiff = Math.abs(torrentYear - showYear);
      const withinTolerance = yearDiff <= 1;

      // Allow ±1 year tolerance for shows that might have different year listings
      if (withinTolerance) {
        return {
          matches: true,
          normalized: { torrent: normalizedTitle, expected: normalizedShow },
          yearCheck: { torrentYear, expectedYear: showYear, withinTolerance: true },
          patternMatched: 'year-after-show',
          showAtStart
        };
      } else {
        // Year exists but doesn't match - reject this torrent
        return {
          matches: false,
          normalized: { torrent: normalizedTitle, expected: normalizedShow },
          yearCheck: { torrentYear, expectedYear: showYear, withinTolerance: false },
          showAtStart,
          rejectionReason: `Year mismatch: torrent has ${torrentYear}, expected ${showYear} (±1 year)`
        };
      }
    }

    // Torrent has no year after show name - fall through to pattern matching below
    // This will match "Robin Hood S01E06" but also the wrong series.
    // This is a known limitation when torrents don't include years.
  }

  // Fallback: check for season markers, quality, or release type immediately after show name
  // (This matches torrents without year in the title)
  const patterns = [
    { name: 'season-number', regex: `s\\d+` },
    { name: 'episode-format', regex: `\\d+x\\d+` },
    { name: 'season-word', regex: `season\\s+\\d+` },
    { name: 'year', regex: `\\d{4}`, enabled: !showYear },
    { name: 'quality', regex: `\\d{3,4}p` },
    { name: 'release-type', regex: `(?:blu.?ray|web.?dl|hdtv|dvd|bdrip|webrip|hdrip)` }
  ];

  for (const patternDef of patterns) {
    if (patternDef.enabled === false) continue;

    const pattern = new RegExp(`^${escapedShow}\\s+${patternDef.regex}`, 'i');
    if (pattern.test(normalizedTitle)) {
      return {
        matches: true,
        normalized: { torrent: normalizedTitle, expected: normalizedShow },
        patternMatched: patternDef.name,
        showAtStart,
        yearCheck: showYear ? { torrentYear: null, expectedYear: showYear, withinTolerance: false } : undefined
      };
    }
  }

  return {
    matches: false,
    normalized: { torrent: normalizedTitle, expected: normalizedShow },
    showAtStart,
    rejectionReason: showAtStart
      ? 'Show name at start but no valid pattern (season/quality/release type) found immediately after'
      : 'Show name not at start of torrent title'
  };
}

/**
 * Check if a torrent title matches a specific TV show episode
 * @param torrentTitle The title of the torrent
 * @param showName The name of the TV show (may include colons and other punctuation)
 * @param season The season number
 * @param episode The episode number
 * @param showYear Optional year when the show first aired (from first_air_date) - improves matching accuracy
 * @param episodeTitle Optional episode title - used to disambiguate when torrents lack years
 * @returns true if the torrent matches the episode
 */
export function isEpisodeMatch(
  torrentTitle: string,
  showName: string,
  season: number,
  episode: number,
  showYear?: number,
  episodeTitle?: string
): boolean {
  return isEpisodeMatchDetailed(torrentTitle, showName, season, episode, showYear, episodeTitle).matches;
}

/**
 * Detailed version of isEpisodeMatch that returns match information
 */
export function isEpisodeMatchDetailed(
  torrentTitle: string,
  showName: string,
  season: number,
  episode: number,
  showYear?: number,
  episodeTitle?: string
): MatchResult {
  const title = torrentTitle.toLowerCase();

  // Check if show name is in the title (with strict matching)
  // This prevents "Robin Hood" from matching "The Robin Hood of El Dorado"
  // If showYear is provided, it will also validate the year matches
  const showMatch = matchesShowTitleDetailed(torrentTitle, showName, showYear);
  if (!showMatch.matches) {
    return {
      ...showMatch,
      rejectionReason: `Show title mismatch: ${showMatch.rejectionReason}`
    };
  }

  const seasonPadded = String(season).padStart(2, '0');
  const episodePadded = String(episode).padStart(2, '0');

  // Common episode patterns
  const patterns = [
    { name: `s${seasonPadded}e${episodePadded}`, display: 'S01E01 format' },
    { name: `s${season}e${episode}`, display: 'S1E1 format' },
    { name: `${season}x${episodePadded}`, display: '1x01 format' },
    { name: `${season}x${episode}`, display: '1x1 format' },
    { name: `season.${season}.episode.${episode}`, display: 'season.1.episode.1 format' },
    { name: `season ${season} episode ${episode}`, display: 'season 1 episode 1 format' },
  ];

  const matchedPattern = patterns.find(p => title.includes(p.name));

  if (!matchedPattern) {
    return {
      matches: false,
      normalized: showMatch.normalized,
      yearCheck: showMatch.yearCheck,
      showAtStart: showMatch.showAtStart,
      rejectionReason: `No episode pattern found for S${seasonPadded}E${episodePadded}`
    };
  }

  // Episode title validation for ambiguous cases (torrents without years)
  // This helps disambiguate between shows with the same name (e.g., "Robin Hood" 2006 vs 2025)
  // #region agent log
  if (showName && showName.toLowerCase().includes('pluribus')) {
    writeDebugLog({location:'torrentMatching.ts:221',message:'Episode title validation entry for Pluribus',data:{showYear,episodeTitle,hasShowYear:!!showYear,hasEpisodeTitle:!!episodeTitle,episodeTitleTrimmed:episodeTitle?.trim()},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'H'});
  }
  // #endregion
  if (showYear && episodeTitle && episodeTitle.trim()) {
    // Check if the torrent includes the show year in the filename
    const normalizedTitle = normalizeTitle(torrentTitle);
    const normalizedShow = normalizeTitle(showName);
    const escapedShow = normalizedShow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const yearPattern = new RegExp(`^${escapedShow}\\s+(\\d{4})`, 'i');
    const hasYearInFilename = yearPattern.test(normalizedTitle);

    // #region agent log
    if (showName && showName.toLowerCase().includes('pluribus')) {
      writeDebugLog({location:'torrentMatching.ts:227',message:'Year check in filename for Pluribus',data:{hasYearInFilename,normalizedTitle,escapedShow},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'H'});
    }
    // #endregion

    // If torrent doesn't have a year, use episode title to disambiguate
    if (!hasYearInFilename) {
      const normalizedEpisodeTitle = normalizeTitle(episodeTitle);
      const episodeWords = normalizedEpisodeTitle
        .split(/\s+/)
        .filter(word => word.length >= 4 && !['the', 'and', 'for', 'with', 'from', 'that', 'this'].includes(word));

      // #region agent log
      if (showName && showName.toLowerCase().includes('pluribus')) {
        writeDebugLog({location:'torrentMatching.ts:232',message:'Episode words extraction for Pluribus',data:{episodeTitle,normalizedEpisodeTitle,episodeWords,episodeWordsLength:episodeWords.length},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'H'});
      }
      // #endregion

      // Check if episodeWords only contains generic words that don't help with matching
      // Generic words like "episode", "part", "chapter" are not meaningful for matching
      // since they're common terms that may not appear in torrent filenames
      const genericWords = ['episode', 'part', 'chapter', 'volume'];
      const hasOnlyGenericWords = episodeWords.length > 0 && 
        episodeWords.every(word => genericWords.includes(word));

      if (episodeWords.length > 0 && !hasOnlyGenericWords) {
        const matchedWords = episodeWords.filter(word => normalizedTitle.includes(word));
        const hasMatchingWord = matchedWords.length > 0;

        if (!hasMatchingWord) {
          // No episode title words match - likely a different series with the same name
          return {
            matches: false,
            normalized: showMatch.normalized,
            yearCheck: showMatch.yearCheck,
            showAtStart: showMatch.showAtStart,
            patternMatched: matchedPattern.display,
            episodeTitleMatch: {
              checked: true,
              hasYear: false,
              wordsMatched: 0,
              totalWords: episodeWords.length
            },
            rejectionReason: `Episode title mismatch: none of ${episodeWords.length} significant words from "${episodeTitle}" found in torrent`
          };
        }

        return {
          matches: true,
          normalized: showMatch.normalized,
          yearCheck: showMatch.yearCheck,
          showAtStart: showMatch.showAtStart,
          patternMatched: matchedPattern.display,
          episodeTitleMatch: {
            checked: true,
            hasYear: false,
            wordsMatched: matchedWords.length,
            totalWords: episodeWords.length
          }
        };
      } else {
        // When episodeWords is empty (all words filtered out due to length < 4 or stopwords),
        // OR when episodeWords only contains generic words like "episode", "part", etc.,
        // we cannot perform meaningful word-based validation. Since we've already validated
        // the show name and episode number (S01E07), we accept the match.
        // Many torrents don't include episode titles in filenames, so requiring the episode
        // title phrase would be too restrictive and would filter out valid torrents.
        // #region agent log
        if (showName && showName.toLowerCase().includes('pluribus')) {
          writeDebugLog({location:'torrentMatching.ts:271',message:'Episode words empty or only generic - accepting match for Pluribus',data:{torrentTitle,normalizedTitle,episodeTitle,normalizedEpisodeTitle,episodeWords,hasOnlyGenericWords},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'H'});
        }
        // #endregion
        return {
          matches: true,
          normalized: showMatch.normalized,
          yearCheck: showMatch.yearCheck,
          showAtStart: showMatch.showAtStart,
          patternMatched: matchedPattern.display,
          episodeTitleMatch: {
            checked: true,
            hasYear: false,
            wordsMatched: 0,
            totalWords: 0
          }
        };
      }
    } else {
      // #region agent log
      if (showName && showName.toLowerCase().includes('pluribus')) {
        writeDebugLog({location:'torrentMatching.ts:293',message:'Torrent has year in filename - accepting match for Pluribus',data:{torrentTitle,hasYearInFilename},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'H'});
      }
      // #endregion
    }

    return {
      matches: true,
      normalized: showMatch.normalized,
      yearCheck: showMatch.yearCheck,
      showAtStart: showMatch.showAtStart,
      patternMatched: matchedPattern.display,
      episodeTitleMatch: {
        checked: true,
        hasYear: hasYearInFilename,
        wordsMatched: undefined,
        totalWords: undefined
      }
    };
  }

  // #region agent log
  if (showName && showName.toLowerCase().includes('pluribus')) {
    writeDebugLog({location:'torrentMatching.ts:308',message:'Final return - no episode title validation for Pluribus',data:{torrentTitle,showYear,episodeTitle,hasShowYear:!!showYear,hasEpisodeTitle:!!episodeTitle},timestamp:Date.now(),sessionId:'debug-session',runId:'production',hypothesisId:'H'});
  }
  // #endregion
  return {
    matches: true,
    normalized: showMatch.normalized,
    yearCheck: showMatch.yearCheck,
    showAtStart: showMatch.showAtStart,
    patternMatched: matchedPattern.display,
    episodeTitleMatch: episodeTitle ? {
      checked: false,
      hasYear: false
    } : undefined
  };
}

/**
 * Check if a torrent title matches a TV show season pack
 * @param torrentTitle The title of the torrent
 * @param showName The name of the TV show (may include colons and other punctuation)
 * @param season The season number
 * @param showYear Optional year when the show first aired (from first_air_date) - improves matching accuracy
 * @returns true if the torrent is a season pack for the specified season
 */
export function isSeasonMatch(
  torrentTitle: string,
  showName: string,
  season: number,
  showYear?: number
): boolean {
  return isSeasonMatchDetailed(torrentTitle, showName, season, showYear).matches;
}

/**
 * Detailed version of isSeasonMatch that returns match information
 */
export function isSeasonMatchDetailed(
  torrentTitle: string,
  showName: string,
  season: number,
  showYear?: number
): MatchResult {
  const title = torrentTitle.toLowerCase();

  // Check if show name is in the title (with strict matching)
  // This prevents "Robin Hood" from matching "The Robin Hood of El Dorado"
  // If showYear is provided, it will also validate the year matches
  const showMatch = matchesShowTitleDetailed(torrentTitle, showName, showYear);
  if (!showMatch.matches) {
    return {
      ...showMatch,
      rejectionReason: `Show title mismatch: ${showMatch.rejectionReason}`
    };
  }

  const seasonPadded = String(season).padStart(2, '0');

  // Season pack patterns
  const patterns = [
    { name: `s${seasonPadded}`, display: 'S01 format' },
    { name: `season.${seasonPadded}`, display: 'season.01 format' },
    { name: `season ${seasonPadded}`, display: 'season 01 format' },
    { name: `season.${season}`, display: 'season.1 format' },
    { name: `season ${season}`, display: 'season 1 format' },
    { name: `.s${seasonPadded}.`, display: '.S01. format' },
    { name: ` s${seasonPadded} `, display: ' S01 ' + 'format' },
  ];

  // Check for season patterns and exclude if it has episode numbers
  const matchedPattern = patterns.find(p => title.includes(p.name));
  const hasEpisodePattern = /[se]\d{1,2}e\d{1,2}|\dx\d{1,2}|episode.\d/i.test(torrentTitle);

  if (!matchedPattern) {
    return {
      matches: false,
      normalized: showMatch.normalized,
      yearCheck: showMatch.yearCheck,
      showAtStart: showMatch.showAtStart,
      rejectionReason: `No season pack pattern found for Season ${season}`
    };
  }

  if (hasEpisodePattern) {
    return {
      matches: false,
      normalized: showMatch.normalized,
      yearCheck: showMatch.yearCheck,
      showAtStart: showMatch.showAtStart,
      patternMatched: matchedPattern.display,
      rejectionReason: 'Torrent has episode pattern (not a season pack)'
    };
  }

  return {
    matches: true,
    normalized: showMatch.normalized,
    yearCheck: showMatch.yearCheck,
    showAtStart: showMatch.showAtStart,
    patternMatched: matchedPattern.display
  };
}

/**
 * Check if a torrent title matches a movie
 * @param torrentTitle The title of the torrent
 * @param movieTitle The title of the movie
 * @param year Optional year for more precise matching
 * @returns true if the torrent matches the movie
 */
export function isMovieMatch(torrentTitle: string, movieTitle: string, year?: number): boolean {
  return isMovieMatchDetailed(torrentTitle, movieTitle, year).matches;
}

/**
 * Detailed version of isMovieMatch that returns match information
 */
export function isMovieMatchDetailed(torrentTitle: string, movieTitle: string, year?: number): MatchResult {
  const normalizedTorrent = normalizeTitle(torrentTitle);
  const normalizedMovie = normalizeTitle(movieTitle);

  // Check if movie title is in torrent title
  const exactMatch = normalizedTorrent.includes(normalizedMovie);

  if (!exactMatch) {
    // Try checking if all words from movie title are present
    const movieWords = normalizedMovie.split(' ').filter(word => word.length > 2);
    const matchedWords = movieWords.filter(word => normalizedTorrent.includes(word));
    const titleHasAllWords = matchedWords.length === movieWords.length;

    if (!titleHasAllWords) {
      return {
        matches: false,
        normalized: { torrent: normalizedTorrent, expected: normalizedMovie },
        rejectionReason: `Movie title not found: only ${matchedWords.length}/${movieWords.length} words matched`
      };
    }
  }

  // If year is provided, check if it's in the title
  if (year) {
    const yearStr = String(year);
    const hasExactYear = torrentTitle.includes(yearStr);
    const prevYear = String(year - 1);
    const nextYear = String(year + 1);
    const hasPrevYear = torrentTitle.includes(prevYear);
    const hasNextYear = torrentTitle.includes(nextYear);

    const torrentYear = hasExactYear ? year : (hasPrevYear ? year - 1 : (hasNextYear ? year + 1 : null));

    if (!hasExactYear && !hasPrevYear && !hasNextYear) {
      return {
        matches: false,
        normalized: { torrent: normalizedTorrent, expected: normalizedMovie },
        yearCheck: { torrentYear: null, expectedYear: year, withinTolerance: false },
        rejectionReason: `Year not found: expected ${year} (±1 year tolerance)`
      };
    }

    return {
      matches: true,
      normalized: { torrent: normalizedTorrent, expected: normalizedMovie },
      yearCheck: { torrentYear, expectedYear: year, withinTolerance: true },
      patternMatched: exactMatch ? 'exact-title-match' : 'all-words-match'
    };
  }

  return {
    matches: true,
    normalized: { torrent: normalizedTorrent, expected: normalizedMovie },
    patternMatched: exactMatch ? 'exact-title-match' : 'all-words-match'
  };
}