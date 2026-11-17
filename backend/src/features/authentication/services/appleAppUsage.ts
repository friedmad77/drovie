import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('AppleAppUsage');

/**
 * Whether this account uses the Drovie app on iPhone or Apple TV (PLX-364).
 *
 * The web app shows a banner advertising the iPhone app. A browser cannot see
 * which apps are installed, but the server sees the app sign in: the native
 * apps talk to the API through URLSession, whose User-Agent always carries
 * `CFNetwork` (no browser sends it), and the iPhone app registers its device
 * for push. Either one, on a sign-in that is still live, means the account
 * already has the app, so the web app stops advertising it.
 *
 * Never throws: a failed lookup answers false, which only means the banner
 * shows, as it did before.
 */
export async function usesAppleApp(userId: number): Promise<boolean> {
  try {
    const result = await pool.query<{ uses: boolean }>(
      `SELECT EXISTS (
                SELECT 1 FROM refresh_tokens
                 WHERE user_id = $1
                   AND revoked = false
                   AND expires_at > NOW()
                   AND user_agent LIKE '%CFNetwork%'
              )
           OR EXISTS (SELECT 1 FROM apns_subscriptions WHERE user_id_int = $1) AS uses`,
      [userId],
    );
    return result.rows[0]?.uses === true;
  } catch (error) {
    logger.warn('Could not check for an Apple app sign-in:', error);
    return false;
  }
}
