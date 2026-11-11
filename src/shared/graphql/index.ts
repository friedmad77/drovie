/**
 * GraphQL Module
 *
 * Re-exports GraphQL client and utilities for use throughout the frontend.
 * Provides typed SDK methods generated from the GraphQL schema.
 */

export { graphqlClient, gql, type GraphQLClientConfig } from './client';

// Export generated types
export * from './generated';

// Export typed SDK instance
import { graphqlClient } from './client';
import { getSdk, type SdkFunctionWrapper } from './generated';

/**
 * Custom wrapper that refreshes auth headers before each GraphQL request.
 * This ensures the SDK always uses the current auth token from localStorage.
 */
const authWrapper: SdkFunctionWrapper = async <T>(
  action: (requestHeaders?: Record<string, string>) => Promise<T>,
  // These parameters are required by SdkFunctionWrapper but not used here
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _operationName: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _operationType?: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _variables?: unknown
): Promise<T> => {
  // Refresh auth headers to ensure they're current before each request
  graphqlClient.refreshAuth();
  return action();
};

/**
 * Typed SDK for making GraphQL requests.
 * Use this instead of raw graphqlClient for type safety.
 *
 * @example
 * const { publicSettings } = await sdk.PublicSettings();
 * const { settings } = await sdk.AllSettings({ category: 'UI_FEATURES' });
 */
export const sdk = getSdk(graphqlClient.getClient(), authWrapper);
