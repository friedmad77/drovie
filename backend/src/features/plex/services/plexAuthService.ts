import configHelper from '../../../shared/utils/configHelper';
import { PlexServerResponse, PlexServerInfo } from '../../../shared/types/index';
import { createServiceLogger } from '../../../utils/logger';

/** TTL for the in-memory getServerUsers cache. Long enough to dedup a
 * scoring run (~1.7k movies, ~tens of minutes worst case) but short
 * enough that user-share changes propagate without a restart. */
const SERVER_USERS_CACHE_TTL_MS = 5 * 60 * 1000;

/** TTL for the in-memory server-info cache. Long because machineIdentifier
 * only changes on PMS rebuild; an hour is plenty short for any practical
 * rename to take effect. */
const SERVER_INFO_CACHE_TTL_MS = 60 * 60 * 1000;

/**
 * Shared users (and, crucially, their **email addresses**) come from this
 * endpoint. It returns XML — `<User id username title email thumb …>` — and is
 * what Tautulli reads today (`plexpy/plextv.py :: get_plextv_friends`).
 *
 * It replaced `https://plex.tv/api/v2/friends`, which Plex retired: that path
 * now answers **410 Gone with an empty body** on both `plex.tv` and
 * `clients.plex.tv`, for `Accept: application/json` and `application/xml`
 * alike. Verified 2026-08-10. 410 is permanent — do not "fix" a failure here
 * by pointing back at it.
 *
 * There is no JSON equivalent. `/api/v2/users` does not exist, and
 * `/api/v2/home/users` covers only Plex Home members, not everyone the server
 * is shared with.
 */
const PLEX_TV_USERS_URL = 'https://plex.tv/api/users';

/**
 * True when plex.tv is telling us the path itself is gone for good.
 *
 * Mirrors `isTraktBlockedError` in `shared/trakt/traktClient.ts`: the point is
 * that a permanently-dead upstream must not be logged like a transient 5xx.
 * Retrying a 410 can never succeed, so it is an operator-actionable bug
 * (ship a code change) rather than noise to be re-attempted every sync.
 */
export function isRetiredPlexEndpointStatus(status: number): boolean {
  return status === 410;
}

const XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = parseInt(body.slice(2), 16);
      return Number.isNaN(code) ? whole : String.fromCodePoint(code);
    }
    if (body.startsWith('#')) {
      const code = parseInt(body.slice(1), 10);
      return Number.isNaN(code) ? whole : String.fromCodePoint(code);
    }
    return XML_ENTITIES[body] ?? whole;
  });
}

export interface PlexTvUser {
  id?: string;
  username?: string;
  title?: string;
  email?: string;
  thumb?: string;
}

/**
 * Pull the users out of a `/api/users` XML body.
 *
 * Deliberately regex-based rather than pulling in an XML parser:
 * `fast-xml-parser` appears in `backend/package.json` only as a transitive
 * `overrides` pin, not as a dependency, and `getSharedUserServerToken` in this
 * same file already parses `<SharedServer>` the same way.
 *
 * Matches only the **opening** `<User …>` tag. Each `<User>` wraps one or more
 * `<Server id="…" name="…">` children, so a looser sweep over `id="…"`
 * attributes would invent extra users out of those.
 *
 * The tag pattern steps over quoted attribute values rather than stopping at
 * the first `>`: XML permits a bare `>` inside an attribute value, so a title
 * like `Dave > All` would otherwise truncate the tag and drop the attributes
 * that follow it — including `email`.
 */
export function parsePlexUsersXml(xml: string): PlexTvUser[] {
  const users: PlexTvUser[] = [];

  for (const match of xml.matchAll(/<User\b((?:[^>"]|"[^"]*")*)\/?>/g)) {
    const attrs: Record<string, string> = {};
    for (const attr of match[1].matchAll(/([\w:-]+)="([^"]*)"/g)) {
      attrs[attr[1]] = decodeXmlEntities(attr[2]);
    }

    // A user with neither an id nor a name is not addressable by anything
    // downstream — skip rather than emit an empty record.
    if (!attrs.id && !attrs.username && !attrs.title) continue;

    users.push({
      id: attrs.id || undefined,
      username: attrs.username || undefined,
      title: attrs.title || undefined,
      email: attrs.email || undefined,
      thumb: attrs.thumb || undefined,
    });
  }

  return users;
}

class PlexAuthService {
  private baseUrl: string | null = null;
  private token: string | null = null;
  private logger = createServiceLogger('PlexAuth');
  private serverUsersCache: { fetchedAt: number; users: unknown[] } | null = null;
  private serverUsersInflight: Promise<unknown[]> | null = null;
  private serverInfoCache: { fetchedAt: number; info: PlexServerInfo } | null = null;

  async initialize(): Promise<boolean> {
    try {
      this.baseUrl = await configHelper.getPlexServerUrl();
      this.token = await configHelper.getPlexToken();
      return !!(this.baseUrl && this.token);
    } catch (error) {
      this.logger.error('Failed to initialize PlexAuthService:', error);
      return false;
    }
  }

  /** Drop cached server info and users, e.g. after the setup wizard switches servers. */
  resetCaches(): void {
    this.serverUsersCache = null;
    this.serverInfoCache = null;
  }

  async getServerMachineId(): Promise<string | null> {
    const info = await this.getServerInfo();
    if (info?.machineIdentifier) {
      this.logger.serviceDebug('plex', `Retrieved Plex server machine ID: ${info.machineIdentifier}`);
    }
    return info?.machineIdentifier ?? null;
  }

  async getServerInfo(): Promise<PlexServerInfo | null> {
    const cached = this.serverInfoCache;
    if (cached && Date.now() - cached.fetchedAt < SERVER_INFO_CACHE_TTL_MS) {
      return cached.info;
    }

    if (!await this.initialize()) {
      return null;
    }

    try {
      const response = await fetch(`${this.baseUrl}?X-Plex-Token=${this.token}`, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        throw new Error(`Plex API error: ${response.status}`);
      }

      const data = await response.json() as PlexServerResponse;
      const machineIdentifier = data.MediaContainer?.machineIdentifier;
      if (!machineIdentifier) {
        this.logger.error('No machine identifier in Plex server response');
        return null;
      }
      const info: PlexServerInfo = {
        machineIdentifier,
        name: data.MediaContainer?.friendlyName ?? null
      };
      this.serverInfoCache = { fetchedAt: Date.now(), info };
      return info;
    } catch (error) {
      this.logger.error('Failed to get Plex server info:', error);
      return null;
    }
  }

  /**
   * Get the server-scoped access token for a shared user.
   * This token has permission to transcode and update timeline on the local server,
   * unlike the user's plex.tv OAuth token which only authenticates to plex.tv.
   *
   * @param plexUserId - The Plex user ID (numeric)
   * @returns The server-scoped access token, or null if not found
   */
  async getSharedUserServerToken(plexUserId: string | number): Promise<string | null> {
    if (!await this.initialize()) {
      return null;
    }

    try {
      // Get the server's machine identifier
      const machineId = await this.getServerMachineId();
      if (!machineId) {
        this.logger.error('Cannot get shared user token: Server machine ID not available');
        return null;
      }

      // Fetch shared servers list from plex.tv using the server admin token
      const url = `https://plex.tv/api/servers/${machineId}/shared_servers?X-Plex-Token=${this.token}`;
      this.logger.info(`Fetching shared user tokens from plex.tv for machine ${machineId}`);

      const response = await fetch(url, {
        headers: {
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(15000)
      });

      if (!response.ok) {
        this.logger.error(`Failed to fetch shared servers: ${response.status} ${response.statusText}`);
        return null;
      }

      // Parse as XML since the plex.tv API returns XML for this endpoint
      const text = await response.text();

      // Parse XML to find the user's accessToken
      // Format: <SharedServer id="..." username="..." userID="..." accessToken="..." .../>
      const userIdStr = String(plexUserId);

      // Use regex to find the user's accessToken from the XML
      // Match userID="123" ... accessToken="xxx" in any order within the SharedServer element
      const sharedServerRegex = new RegExp(
        `<SharedServer[^>]*\\buserID="${userIdStr}"[^>]*>`,
        'i'
      );
      const match = text.match(sharedServerRegex);

      if (match) {
        // Extract accessToken from the matched element
        const tokenMatch = match[0].match(/accessToken="([^"]+)"/);
        if (tokenMatch && tokenMatch[1]) {
          this.logger.info(`Found server-scoped token for user ${plexUserId}`);
          return tokenMatch[1];
        }
      }

      // Also try matching with userID in different position
      const altRegex = new RegExp(
        `<SharedServer[^>]*\\baccessToken="([^"]+)"[^>]*\\buserID="${userIdStr}"[^>]*>`,
        'i'
      );
      const altMatch = text.match(altRegex);
      if (altMatch && altMatch[1]) {
        this.logger.info(`Found server-scoped token for user ${plexUserId} (alt match)`);
        return altMatch[1];
      }

      this.logger.warn(`No server-scoped token found for user ${plexUserId}. User may be the server owner or not shared.`);
      return null;
    } catch (error) {
      this.logger.error(`Failed to get shared user server token for ${plexUserId}:`, error);
      return null;
    }
  }

  async validateUserToken(token: string): Promise<{
    id: number;
    uuid: string;
    username: string;
    title: string;
    email: string;
    thumb: string;
  } | null> {
    try {
      const response = await fetch('https://plex.tv/users/account.json', {
        headers: {
          'X-Plex-Token': token,
          'X-Plex-Product': 'Plex Request App',
          'X-Plex-Version': '1.0.0',
          'X-Plex-Client-Identifier': 'plex-request-app'
        },
        signal: AbortSignal.timeout(10000)
      });

      if (!response.ok) {
        return null;
      }

      const data = await response.json() as { user?: {
        id: number;
        uuid: string;
        username: string;
        title: string;
        email: string;
        thumb: string;
      } };
      return data?.user || null;
    } catch (error) {
      this.logger.error('Token validation failed:', error);
      return null;
    }
  }

  async authenticateUser(username: string, password: string): Promise<{
    user: {
      id: number;
      uuid: string;
      username: string;
      title: string;
      email: string;
      thumb: string;
      authToken?: string;
      authentication_token?: string;
    };
    authToken: string;
  } | null> {
    const maxRetries = 3;
    const baseDelay = 1000; // 1 second

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        this.logger.info(`Plex authentication attempt ${attempt}/${maxRetries} for user: ${username}`);

        const response = await fetch('https://plex.tv/users/sign_in.json', {
          method: 'POST',
          headers: {
            'X-Plex-Product': 'Plex Request App',
            'X-Plex-Version': '1.0.0',
            'X-Plex-Client-Identifier': 'plex-request-app',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            user: {
              login: username,
              password: password
            }
          }),
          signal: AbortSignal.timeout(10000)
        });

        if (!response.ok) {
          // Log detailed error information
          const errorBody = await response.text().catch(() => 'Unable to read error body');
          this.logger.error(`Plex authentication failed for ${username} (attempt ${attempt}/${maxRetries}):`, {
            status: response.status,
            statusText: response.statusText,
            headers: Object.fromEntries(response.headers.entries()),
            body: errorBody
          });

          // For 401 Unauthorized, don't retry (bad credentials)
          if (response.status === 401) {
            this.logger.info(`Authentication failed due to invalid credentials, not retrying`);
            return null;
          }

          // For server errors (5xx) or rate limiting (429), retry
          if ((response.status >= 500 || response.status === 429) && attempt < maxRetries) {
            const delay = baseDelay * Math.pow(2, attempt - 1); // Exponential backoff
            this.logger.info(`Retrying after ${delay}ms due to server error (${response.status})`);
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
          }

          return null;
        }

        const data = await response.json() as {
          user?: {
            id: number;
            uuid: string;
            username: string;
            title: string;
            email: string;
            thumb: string;
            authToken?: string;
            authentication_token?: string;
          };
        };

        if (data && data.user) {
          this.logger.info(`Plex authentication successful for ${username} on attempt ${attempt}`);
          return {
            user: data.user,
            authToken: data.user.authToken || data.user.authentication_token || ''
          };
        }

        return null;
      } catch (error) {
        // Enhanced error logging for timeout and network issues
        const isLastAttempt = attempt === maxRetries;

        if (error instanceof Error) {
          if (error.name === 'AbortError' || error.name === 'TimeoutError') {
            this.logger.error(`Plex authentication timeout for ${username} (attempt ${attempt}/${maxRetries}):`, {
              errorName: error.name,
              errorMessage: error.message
            });

            // Retry on timeout if not last attempt
            if (!isLastAttempt) {
              const delay = baseDelay * Math.pow(2, attempt - 1);
              this.logger.info(`Retrying after ${delay}ms due to timeout`);
              await new Promise(resolve => setTimeout(resolve, delay));
              continue;
            }
          } else if (error.message.includes('fetch failed') || error.message.includes('ECONNREFUSED') || error.message.includes('ENOTFOUND')) {
            this.logger.error(`Plex authentication network error for ${username} (attempt ${attempt}/${maxRetries}):`, {
              errorName: error.name,
              errorMessage: error.message,
              possibleCause: 'Network connectivity issue or Plex.tv is down'
            });

            // Retry on network error if not last attempt
            if (!isLastAttempt) {
              const delay = baseDelay * Math.pow(2, attempt - 1);
              this.logger.info(`Retrying after ${delay}ms due to network error`);
              await new Promise(resolve => setTimeout(resolve, delay));
              continue;
            }
          } else {
            this.logger.error(`Plex authentication unexpected error for ${username} (attempt ${attempt}/${maxRetries}):`, {
              errorName: error.name,
              errorMessage: error.message,
              stack: error.stack
            });

            // Don't retry on unexpected errors
            return null;
          }
        } else {
          this.logger.error(`Plex authentication failed with unknown error (attempt ${attempt}/${maxRetries}):`, error);
          return null;
        }

        // If we've exhausted all retries, return null
        return null;
      }
    }

    // Should not reach here, but return null as fallback
    return null;
  }

  async isUserAuthorizedOnServer(userInfo: {
    username: string;
    email: string;
    title: string;
    loginUsername: string;
  }): Promise<boolean> {
    try {
      this.logger.serviceDebug('plex', `Checking authorization for user:`, JSON.stringify(userInfo, null, 2));

      // Get the list of users authorized on this Plex server
      const serverUsers = await this.getServerUsers();
      this.logger.serviceDebug('plex', `Found ${serverUsers.length} server users for authorization check`);

      if (serverUsers.length === 0) {
        this.logger.serviceDebug('plex', 'No server users found - this will cause authorization to fail');
        return false;
      }

      // Check if any of the user's identifiers match the authorized users list
      const isAuthorized = serverUsers.some((user: unknown) => {
        const u = user as { email?: string; username?: string; title?: string; name?: string };

        // Check against all possible user identifiers
        const userIdentifiers = [
          userInfo.email?.toLowerCase(),
          userInfo.username?.toLowerCase(),
          userInfo.title?.toLowerCase(),
          userInfo.loginUsername?.toLowerCase()
        ].filter(Boolean);

        const serverIdentifiers = [
          u.email?.toLowerCase(),
          u.username?.toLowerCase(),
          u.title?.toLowerCase(),
          u.name?.toLowerCase()
        ].filter(Boolean);

        this.logger.serviceDebug('plex', `Comparing user identifiers ${JSON.stringify(userIdentifiers)} against server identifiers ${JSON.stringify(serverIdentifiers)}`);

        // Return true if any user identifier matches any server identifier
        const matches = userIdentifiers.some(userIdent =>
          serverIdentifiers.some(serverIdent => userIdent === serverIdent)
        );

        if (matches) {
          this.logger.serviceDebug('plex', `Found matching user:`, JSON.stringify(u, null, 2));
        }

        return matches;
      });

      this.logger.serviceDebug('plex', `Authorization ${isAuthorized ? 'GRANTED' : 'DENIED'} for ${userInfo.loginUsername}`);

      return isAuthorized;
    } catch (error) {
      this.logger.error('Error checking user authorization on server:', error);
      // On error, deny access for security
      return false;
    }
  }

  async getServerUsers(): Promise<unknown[]> {
    const cached = this.serverUsersCache;
    if (cached && Date.now() - cached.fetchedAt < SERVER_USERS_CACHE_TTL_MS) {
      return cached.users;
    }
    // Dedup concurrent cold-cache callers (scoring job + login + admin
    // endpoint hitting at once) onto a single in-flight fetch.
    if (this.serverUsersInflight) {
      return this.serverUsersInflight;
    }
    this.serverUsersInflight = this.fetchServerUsers()
      .then(users => {
        this.serverUsersCache = { fetchedAt: Date.now(), users };
        return users;
      })
      .finally(() => {
        this.serverUsersInflight = null;
      });
    return this.serverUsersInflight;
  }

  private async fetchServerUsers(): Promise<unknown[]> {
    if (!await this.initialize()) {
      throw new Error('Plex service not configured');
    }

    try {
      const allUsers: unknown[] = [];

      // 1. Get server owner info from plex.tv account endpoint
      try {
        const ownerResponse = await fetch('https://plex.tv/api/v2/user', {
          headers: {
            'Accept': 'application/json',
            'X-Plex-Token': this.token!,
            'X-Plex-Product': 'Plex Request App',
            'X-Plex-Version': '1.0.0',
            'X-Plex-Client-Identifier': 'plex-request-app'
          },
          signal: AbortSignal.timeout(15000)
        });

        if (ownerResponse.ok) {
          const rawOwnerData = await ownerResponse.json();

          const ownerData = rawOwnerData as {
            id?: number;
            uuid?: string;
            username?: string;
            title?: string;
            email?: string;
            thumb?: string;
          };

          const serverOwner = {
            id: ownerData.id?.toString() || ownerData.uuid,
            email: ownerData.email,
            username: ownerData.username,
            title: ownerData.title || 'Server Owner',
            name: ownerData.username,
            thumb: ownerData.thumb,
            isOwner: true
          };

          this.logger.serviceDebug('plex', `Adding server owner to authorized users: ${serverOwner.username} (${serverOwner.email})`);
          allUsers.push(serverOwner);
        } else {
          this.logger.warn('Failed to fetch server owner from plex.tv');
          // SECURITY: Use environment variable fallback instead of hardcoded credentials
          const fallbackEmail = process.env.PLEX_SERVER_OWNER_EMAIL;
          const fallbackUsername = process.env.PLEX_SERVER_OWNER_USERNAME || 'server-owner';
          if (fallbackEmail) {
            allUsers.push({
              email: fallbackEmail,
              username: fallbackUsername,
              title: 'Server Owner',
              name: fallbackUsername,
              isOwner: true
            });
          } else {
            this.logger.warn('No PLEX_SERVER_OWNER_EMAIL configured - server owner will be determined dynamically');
          }
        }
      } catch (error) {
        this.logger.warn('Error fetching server owner from plex.tv:', error);
        // SECURITY: Use environment variable fallback instead of hardcoded credentials
        const fallbackEmail = process.env.PLEX_SERVER_OWNER_EMAIL;
        const fallbackUsername = process.env.PLEX_SERVER_OWNER_USERNAME || 'server-owner';
        if (fallbackEmail) {
          allUsers.push({
            email: fallbackEmail,
            username: fallbackUsername,
            title: 'Server Owner',
            name: fallbackUsername,
            isOwner: true
          });
        }
      }

      // 2. Get shared users from plex.tv (the only source of their email
      //    addresses — a user who has never signed in to this app has no row
      //    in `users` to fall back on, and newsletterRecipientService skips
      //    anyone it cannot email).
      try {
        this.logger.debug('Fetching shared users from plex.tv');

        const usersResponse = await fetch(PLEX_TV_USERS_URL, {
          headers: {
            'Accept': 'application/xml',
            'X-Plex-Token': this.token!,
            'X-Plex-Product': 'Plex Request App',
            'X-Plex-Version': '1.0.0',
            'X-Plex-Client-Identifier': 'plex-request-app'
          },
          signal: AbortSignal.timeout(15000)
        });

        if (usersResponse.ok) {
          const sharedUsers = parsePlexUsersXml(await usersResponse.text());

          const withEmail = sharedUsers.filter(u => u.email).length;
          this.logger.debug(
            `Retrieved ${sharedUsers.length} shared users from plex.tv (${withEmail} with an email)`
          );

          sharedUsers.forEach((user) => {
            const isDuplicate = allUsers.some(existingUser => {
              const e = existingUser as { email?: string; username?: string; id?: string };
              return (user.email && e.email && user.email.toLowerCase() === e.email.toLowerCase()) ||
                     (user.username && e.username && user.username.toLowerCase() === e.username.toLowerCase()) ||
                     (user.id && e.id && user.id === e.id);
            });

            if (!isDuplicate && (user.email || user.username)) {
              allUsers.push({
                id: user.id,
                email: user.email,
                username: user.username,
                title: user.title || user.username,
                name: user.username,
                thumb: user.thumb
              });
            }
          });
        } else if (isRetiredPlexEndpointStatus(usersResponse.status)) {
          // Permanent, not transient: retrying can never succeed, so this is a
          // code change waiting to happen, not a blip. Logged at error and
          // worded so it can't be read as one more flaky upstream — the last
          // time this happened it sat at warn next to real 5xx noise and
          // quietly froze every shared user's newsletter row.
          this.logger.error(
            `plex.tv ${PLEX_TV_USERS_URL} returned 410 Gone — this endpoint has been ` +
            `permanently retired by Plex and will never succeed again. Shared-user ` +
            `email addresses can no longer be synced; users who have never signed in ` +
            `to this app will stop receiving newsletters until the code is pointed at ` +
            `a replacement endpoint.`
          );
        } else {
          const errorText = await usersResponse.text().catch(() => 'Unable to read error');
          this.logger.warn(
            `plex.tv users error: ${usersResponse.status} - ${errorText.substring(0, 200)}`
          );
        }
      } catch (error) {
        this.logger.warn('Failed to fetch shared users from plex.tv:', error);
      }

      // 3. Get lastSeenAt from Plex server's play history (requires Plex Pass)
      // This queries the local server for when each user last watched something
      try {
        // Query play history from local Plex server - this requires Plex Pass
        const historyUrl = `${this.baseUrl}/status/sessions/history/all?X-Plex-Token=${this.token}`;
        this.logger.debug(`Fetching play history from Plex server`);

        const historyResponse = await fetch(historyUrl, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(15000)
        });

        if (historyResponse.ok) {
          const historyData = await historyResponse.json() as {
            MediaContainer?: {
              Metadata?: Array<{
                accountID?: number;
                viewedAt?: number;
              }>;
            };
          };

          // Build a map of accountID to most recent viewedAt timestamp
          const lastSeenMap = new Map<string, number>();
          const entries = historyData.MediaContainer?.Metadata || [];

          entries.forEach((entry) => {
            const accountId = entry.accountID?.toString();
            const viewedAt = entry.viewedAt;

            if (accountId && viewedAt) {
              // Keep the most recent viewedAt for each account
              const existing = lastSeenMap.get(accountId);
              if (!existing || viewedAt > existing) {
                lastSeenMap.set(accountId, viewedAt);
              }
            }
          });

          this.logger.debug(`Built lastSeenAt map from ${entries.length} history entries for ${lastSeenMap.size} unique users`);

          // Merge lastSeenAt into existing users (convert Unix timestamp to ISO string)
          let matchedCount = 0;
          allUsers.forEach((user) => {
            const u = user as { id?: string; lastSeenAt?: string };
            if (u.id && lastSeenMap.has(u.id)) {
              const timestamp = lastSeenMap.get(u.id)!;
              u.lastSeenAt = new Date(timestamp * 1000).toISOString();
              matchedCount++;
            }
          });
          this.logger.debug(`Matched lastSeenAt for ${matchedCount}/${allUsers.length} users`);
        } else {
          const errorText = await historyResponse.text().catch(() => 'Unable to read error');
          this.logger.warn(`Plex play history error: ${historyResponse.status} - ${errorText.substring(0, 200)}`);
        }
      } catch (error) {
        this.logger.warn('Failed to fetch play history from Plex (non-critical):', error);
      }

      // 4. Fallback: Also try local /accounts endpoint for any managed users
      const accountsUrl = `${this.baseUrl}/accounts?X-Plex-Token=${this.token}`;
      try {
        const accountsResponse = await fetch(accountsUrl, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(15000)
        });

        if (accountsResponse.ok) {
          const accountsData = await accountsResponse.json() as { MediaContainer?: { Account?: unknown[] } };
          const localAccounts = accountsData?.MediaContainer?.Account || [];

          localAccounts.forEach(user => {
            const u = user as { id?: number; email?: string; username?: string; name?: string; thumb?: string };
            const isDuplicate = allUsers.some(existingUser => {
              const e = existingUser as { email?: string; username?: string; id?: string };
              return (u.email && e.email && u.email.toLowerCase() === e.email.toLowerCase()) ||
                     (u.username && e.username && u.username.toLowerCase() === e.username.toLowerCase()) ||
                     (u.id && e.id && u.id.toString() === e.id);
            });

            if (!isDuplicate) {
              allUsers.push({
                id: u.id?.toString(),
                email: u.email,
                username: u.username || u.name,
                title: u.name || u.username,
                name: u.name || u.username,
                thumb: u.thumb
              });
            }
          });
        }
      } catch (error) {
        this.logger.serviceDebug('plex', 'Failed to fetch local accounts (non-critical):', error);
      }

      this.logger.debug(`Total Plex users found: ${allUsers.length}`);
      this.logger.serviceDebug('plex', `All users data:`, JSON.stringify(allUsers, null, 2));

      return allUsers;
    } catch (error) {
      this.logger.error('Error fetching Plex server users:', error);
      // SECURITY: Use environment variable fallback instead of hardcoded credentials
      const fallbackEmail = process.env.PLEX_SERVER_OWNER_EMAIL;
      const fallbackUsername = process.env.PLEX_SERVER_OWNER_USERNAME || 'server-owner';
      if (fallbackEmail) {
        return [{
          email: fallbackEmail,
          username: fallbackUsername,
          title: 'Server Owner',
          name: fallbackUsername,
          isOwner: true
        }];
      }
      // Return empty array if no owner configured - prevents unauthorized access
      return [];
    }
  }
}

export default new PlexAuthService();
