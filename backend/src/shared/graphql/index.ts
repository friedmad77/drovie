/**
 * GraphQL Module
 *
 * Main export point for GraphQL infrastructure.
 *
 * Usage in index.ts:
 *   import { setupGraphQL } from './shared/graphql';
 *
 *   const httpServer = http.createServer(app);
 *   await setupGraphQL(app, httpServer, pool);
 */

// Server setup
export {
  setupGraphQL,
  createGraphQLServer,
  mountGraphQLMiddleware,
  GraphQLServerOptions,
  GraphQLMiddlewareOptions,
} from './server';

// Context
export {
  GraphQLContext,
  GraphQLUser,
  createContextFactory,
  AuthenticationError,
  ForbiddenError,
} from './context';

// DataLoaders
export { DataLoaders, createDataLoaders } from './dataloaders';

// Performance utilities
export {
  createDepthLimitRule,
  createComplexityPlugin,
  createLoggingPlugin,
  validateInputSize,
  performanceDefaults,
  PerformanceConfig,
} from './utils/performance';

// Resolvers
export { baseResolvers } from './resolvers/base';
