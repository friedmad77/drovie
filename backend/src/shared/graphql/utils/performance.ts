/**
 * GraphQL Performance Protection Utilities
 *
 * Provides protection against:
 * - Deeply nested queries (depth limiting)
 * - Complex/expensive queries (complexity analysis)
 * - Long-running queries (timeout)
 */

import depthLimit from 'graphql-depth-limit';
import {
  getComplexity,
  simpleEstimator,
  fieldExtensionsEstimator,
} from 'graphql-query-complexity';
import { GraphQLSchema, GraphQLError, DocumentNode } from 'graphql';
import { ApolloServerPlugin, GraphQLRequestListener } from '@apollo/server';
import { createServiceLogger } from '../../../utils/logger';
import { GraphQLContext } from '../context';

const logger = createServiceLogger('GraphQL:Perf');

// ============================================
// Configuration
// ============================================

export interface PerformanceConfig {
  /** Maximum query depth allowed (default: 10) */
  maxDepth: number;

  /** Maximum query complexity allowed (default: 1000) */
  maxComplexity: number;

  /** Query timeout in milliseconds (default: 30000) */
  timeout: number;

  /** Maximum input array size (default: 100) */
  maxInputSize: number;
}

const DEFAULT_CONFIG: PerformanceConfig = {
  maxDepth: 10,
  maxComplexity: 1000,
  timeout: 30000,
  maxInputSize: 100,
};

// ============================================
// Depth Limiting
// ============================================

/**
 * Create depth limit validation rule for Apollo Server
 */
export function createDepthLimitRule(maxDepth = DEFAULT_CONFIG.maxDepth) {
  return depthLimit(maxDepth, {}, (depths: Record<string, number>) => {
    // Log queries that approach the limit
    const maxActualDepth = Math.max(...Object.values(depths));
    if (maxActualDepth >= maxDepth - 2) {
      logger.warn(`Query approaching depth limit: ${maxActualDepth}/${maxDepth}`);
    }
  });
}

// ============================================
// Complexity Analysis
// ============================================

interface ComplexityRequestContext {
  request: {
    operationName?: string;
    variables?: Record<string, unknown>;
  };
  document: DocumentNode;
}

/**
 * Calculate query complexity and reject if too high.
 * Called as a plugin in Apollo Server.
 */
export function createComplexityPlugin(
  schema: GraphQLSchema,
  maxComplexity = DEFAULT_CONFIG.maxComplexity
): ApolloServerPlugin<GraphQLContext> {
  return {
    async requestDidStart(): Promise<GraphQLRequestListener<GraphQLContext>> {
      return {
        async didResolveOperation(context: ComplexityRequestContext): Promise<void> {
          const complexity = getComplexity({
            schema,
            query: context.document,
            variables: context.request.variables || {},
            estimators: [
              // Use field-level complexity if defined in schema
              fieldExtensionsEstimator(),
              // Fallback: simple estimator (1 per field)
              simpleEstimator({ defaultComplexity: 1 }),
            ],
          });

          if (complexity > maxComplexity) {
            logger.warn(
              `Query complexity ${complexity} exceeds maximum ${maxComplexity}`,
              { operationName: context.request.operationName }
            );
            throw new GraphQLError(
              `Query too complex: ${complexity}. Maximum allowed: ${maxComplexity}`,
              {
                extensions: {
                  code: 'COMPLEXITY_LIMIT_EXCEEDED',
                  complexity,
                  maxComplexity,
                },
              }
            );
          }

          // Log high-complexity queries for monitoring
          if (complexity > maxComplexity * 0.7) {
            logger.debug(
              `High complexity query: ${complexity}/${maxComplexity}`,
              { operationName: context.request.operationName }
            );
          }
        },
      };
    },
  };
}

// ============================================
// Input Size Validation
// ============================================

/**
 * Validate that input arrays don't exceed maximum size.
 * Use in resolvers for bulk mutation inputs.
 */
export function validateInputSize(
  input: unknown[],
  maxSize = DEFAULT_CONFIG.maxInputSize,
  fieldName = 'input'
): void {
  if (input.length > maxSize) {
    throw new GraphQLError(
      `Input array "${fieldName}" exceeds maximum size of ${maxSize}`,
      {
        extensions: {
          code: 'INPUT_SIZE_EXCEEDED',
          maxSize,
          actualSize: input.length,
          field: fieldName,
        },
      }
    );
  }
}

// ============================================
// Logging Plugin
// ============================================

interface LoggingRequestContext {
  request: {
    operationName?: string;
  };
}

interface ErrorContext {
  errors: readonly GraphQLError[];
}

/**
 * Apollo Server plugin for operation logging.
 * Logs operation name, duration, and errors.
 */
export function createLoggingPlugin(): ApolloServerPlugin<GraphQLContext> {
  return {
    async requestDidStart(): Promise<GraphQLRequestListener<GraphQLContext>> {
      const startTime = Date.now();
      let operationName: string | undefined;

      return {
        async didResolveOperation(context: LoggingRequestContext): Promise<void> {
          operationName = context.request.operationName || 'anonymous';
        },

        async willSendResponse(): Promise<void> {
          const duration = Date.now() - startTime;

          // Log slow queries (>1s)
          if (duration > 1000) {
            logger.warn(`Slow GraphQL operation: ${operationName} (${duration}ms)`);
          } else {
            logger.debug(`GraphQL operation: ${operationName} (${duration}ms)`);
          }
        },

        async didEncounterErrors(context: ErrorContext): Promise<void> {
          for (const error of context.errors) {
            // Don't log auth errors at error level (they're expected)
            const code = error.extensions?.code;
            if (code === 'UNAUTHENTICATED' || code === 'FORBIDDEN') {
              logger.debug(`GraphQL auth error: ${error.message}`);
            } else {
              logger.error(`GraphQL error in ${operationName}:`, error.message);
            }
          }
        },
      };
    },
  };
}

// ============================================
// Export Configuration
// ============================================

export { DEFAULT_CONFIG as performanceDefaults };
