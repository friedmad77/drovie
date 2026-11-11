/**
 * GraphQL Client
 *
 * Minimal GraphQL client using graphql-request that mirrors the existing
 * apiClient patterns for authentication and error handling.
 *
 * Phase 0: Basic client setup with auth handling
 * Future phases will add typed operations via codegen
 */

import { GraphQLClient, ClientError } from 'graphql-request';

// ============================================
// Types
// ============================================

export interface GraphQLClientConfig {
  /** Callback when token expires (mirrors apiClient) */
  onTokenExpired?: (reason?: 'expired' | 'malformed' | 'invalid') => void;
}

export interface GraphQLErrorExtensions {
  code?: string;
  http?: { status?: number };
}

// ============================================
// Client Implementation
// ============================================

class PlexRequestGraphQLClient {
  private client: GraphQLClient;
  private baseURL: string;
  private onTokenExpired?: (reason?: 'expired' | 'malformed' | 'invalid') => void;

  constructor() {
    // Use same hostname detection as apiClient
    const isDevelopment =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    // In production, use window.location.origin if VITE_API_URL is not set
    // graphql-request requires an absolute URL, not a relative path
    this.baseURL = isDevelopment
      ? (import.meta.env.VITE_API_URL || 'http://localhost:3001')
      : (import.meta.env.VITE_API_URL || window.location.origin);

    const endpoint = `${this.baseURL}/api/graphql`;

    this.client = new GraphQLClient(endpoint, {
      headers: this.getAuthHeaders(),
    });
  }

  /**
   * Set callback for token expiration (mirrors apiClient pattern)
   */
  setOnTokenExpired(
    callback: (reason?: 'expired' | 'malformed' | 'invalid') => void
  ): void {
    this.onTokenExpired = callback;
  }

  /**
   * Get current auth headers
   */
  private getAuthHeaders(): Record<string, string> {
    const token = localStorage.getItem('authToken');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  /**
   * Update client headers (call after login/logout)
   */
  refreshAuth(): void {
    this.client.setHeaders(this.getAuthHeaders());
  }

  /**
   * Execute a GraphQL request with error handling
   */
  async request<T = unknown, V extends Record<string, unknown> = Record<string, unknown>>(
    document: string,
    variables?: V
  ): Promise<T> {
    // Ensure latest auth headers
    this.client.setHeaders(this.getAuthHeaders());

    try {
      const result = await this.client.request<T>(document, variables);
      return result;
    } catch (error) {
      // Handle GraphQL errors with auth handling
      if (error instanceof ClientError) {
        const handled = await this.handleClientError(error);
        if (handled) {
          // Retry with fresh token
          this.client.setHeaders(this.getAuthHeaders());
          return this.client.request<T>(document, variables);
        }
      }
      throw error;
    }
  }

  /**
   * Handle GraphQL client errors (auth, etc.)
   * Returns true if error was handled and request should be retried
   */
  private async handleClientError(error: ClientError): Promise<boolean> {
    const response = error.response;

    // Check for auth errors in extensions
    const authError = response.errors?.find((e) => {
      const ext = e.extensions as GraphQLErrorExtensions | undefined;
      return ext?.code === 'UNAUTHENTICATED' || ext?.code === 'FORBIDDEN';
    });

    if (authError) {
      const ext = authError.extensions as GraphQLErrorExtensions | undefined;
      const code = ext?.code;

      // Determine error reason from message
      let errorReason: 'expired' | 'malformed' | 'invalid' = 'invalid';
      const errorMsg = authError.message.toLowerCase();

      if (errorMsg.includes('expired')) {
        errorReason = 'expired';
      } else if (errorMsg.includes('malformed')) {
        errorReason = 'malformed';
      }

      console.log('[GraphQLClient] Auth error detected:', {
        code,
        message: authError.message,
        reason: errorReason,
      });

      // Try to refresh token
      const refreshed = await this.attemptTokenRefresh();
      if (refreshed) {
        return true; // Retry with new token
      }

      // Token refresh failed, notify
      this.onTokenExpired?.(errorReason);
      return false;
    }

    return false;
  }

  /**
   * Attempt to refresh the auth token (mirrors apiClient)
   */
  private async attemptTokenRefresh(): Promise<boolean> {
    try {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        return false;
      }

      const response = await fetch(`${this.baseURL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (response.ok) {
        const data = await response.json();
        localStorage.setItem('authToken', data.token);
        if (data.refreshToken) {
          localStorage.setItem('refreshToken', data.refreshToken);
        }
        console.log('[GraphQLClient] Token refreshed successfully');
        return true;
      }

      console.log('[GraphQLClient] Token refresh failed, clearing tokens');
      localStorage.removeItem('authToken');
      localStorage.removeItem('refreshToken');
      return false;
    } catch (error) {
      console.error('[GraphQLClient] Token refresh error:', error);
      localStorage.removeItem('authToken');
      localStorage.removeItem('refreshToken');
      return false;
    }
  }

  /**
   * Get the underlying GraphQL client for advanced use
   */
  getClient(): GraphQLClient {
    return this.client;
  }

  /**
   * Get the GraphQL endpoint URL
   */
  getEndpoint(): string {
    return `${this.baseURL}/api/graphql`;
  }
}

// ============================================
// Singleton Export
// ============================================

export const graphqlClient = new PlexRequestGraphQLClient();

// Re-export GraphQL request types for convenience
export { gql } from 'graphql-request';

// ============================================
// Example Usage (for documentation)
// ============================================

/**
 * Example usage:
 *
 * import { graphqlClient, gql } from '@/shared/graphql/client';
 *
 * // Simple query
 * const HEALTH_QUERY = gql`
 *   query Health {
 *     health {
 *       status
 *       timestamp
 *       version
 *     }
 *   }
 * `;
 *
 * const result = await graphqlClient.request(HEALTH_QUERY);
 * console.log(result.health.status);
 *
 * // With variables
 * const SETTINGS_QUERY = gql`
 *   query Settings($sectionId: SettingsSectionId) {
 *     settings(sectionId: $sectionId) {
 *       key
 *       value
 *     }
 *   }
 * `;
 *
 * const settings = await graphqlClient.request(SETTINGS_QUERY, {
 *   sectionId: 'email'
 * });
 */
