/**
 * Apollo Server Configuration
 *
 * Sets up the GraphQL server with:
 * - Schema-first SDL loading
 * - Per-request context with auth
 * - Performance protections
 * - DataLoader integration
 * - Logging and observability
 */

import { ApolloServer, ApolloServerPlugin } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express4';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { makeExecutableSchema } from '@graphql-tools/schema';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';
import express, { Express, Request } from 'express';
import http from 'http';
import cors from 'cors';

import { resolveCorsOrigin } from '../utils/corsOrigin';
import { GraphQLContext, createContextFactory } from './context';
import { baseResolvers } from './resolvers/base';
import { settingsResolvers } from './resolvers/settings';
import { movieResolvers } from './resolvers/movie';
import { tvShowResolvers } from './resolvers/tvshow';
import { requestResolvers } from './resolvers/request';
import { listResolvers } from './resolvers/list';
import { personResolvers } from './resolvers/person';
import { withKidCap } from './kidCap';
import {
  createDepthLimitRule,
  createComplexityPlugin,
  createLoggingPlugin,
} from './utils/performance';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('GraphQL');

// ============================================
// Schema Loading
// ============================================

/**
 * Load and merge all GraphQL schema files
 */
function loadSchema(): string {
  const schemaDir = join(__dirname, 'schema');

  // Load all schema files (order matters: base first, then types used by others)
  // request.graphql must come before movie.graphql since Movie uses MovieRequest
  const baseSchema = readFileSync(join(schemaDir, 'base.graphql'), 'utf-8');
  const settingsSchema = readFileSync(join(schemaDir, 'settings.graphql'), 'utf-8');
  const requestSchema = readFileSync(join(schemaDir, 'request.graphql'), 'utf-8');
  const movieSchema = readFileSync(join(schemaDir, 'movie.graphql'), 'utf-8');
  const tvshowSchema = readFileSync(join(schemaDir, 'tvshow.graphql'), 'utf-8');
  const listSchema = readFileSync(join(schemaDir, 'list.graphql'), 'utf-8');
  const personSchema = readFileSync(join(schemaDir, 'person.graphql'), 'utf-8');

  // Merge schemas
  return [baseSchema, settingsSchema, requestSchema, movieSchema, tvshowSchema, listSchema, personSchema].join('\n');
}

// ============================================
// Server Configuration
// ============================================

export interface GraphQLServerOptions {
  /** Database connection pool */
  pool: Pool;

  /** HTTP server for graceful shutdown */
  httpServer: http.Server;

  /** Maximum query depth (default: 10) */
  maxDepth?: number;

  /** Maximum query complexity (default: 1000) */
  maxComplexity?: number;

  /** Enable introspection (default: true in dev, false in prod) */
  introspection?: boolean;
}

/**
 * Create and configure Apollo Server
 */
export async function createGraphQLServer({
  httpServer,
  maxDepth = 10,
  maxComplexity = 1000,
  introspection,
}: GraphQLServerOptions): Promise<ApolloServer<GraphQLContext>> {
  // Load SDL schema
  const typeDefs = loadSchema();

  // Merge resolvers from all modules
  const resolvers = {
    ...baseResolvers,
    ...movieResolvers.Movie ? { Movie: movieResolvers.Movie } : {},
    ...tvShowResolvers.TVShow ? { TVShow: tvShowResolvers.TVShow } : {},
    ...listResolvers.ListItem ? { ListItem: listResolvers.ListItem } : {},
    ...personResolvers.Person ? { Person: personResolvers.Person } : {},
    ...personResolvers.PersonCredit ? { PersonCredit: personResolvers.PersonCredit } : {},
    // Browse queries filtered for kid accounts (PLX-399).
    Query: withKidCap({
      ...baseResolvers.Query,
      ...settingsResolvers.Query,
      ...movieResolvers.Query,
      ...tvShowResolvers.Query,
      ...requestResolvers.Query,
      ...listResolvers.Query,
      ...personResolvers.Query,
    }),
    Mutation: {
      ...baseResolvers.Mutation,
      ...settingsResolvers.Mutation,
      ...requestResolvers.Mutation,
    },
  };

  // Create executable schema
  const schema = makeExecutableSchema({
    typeDefs,
    resolvers,
  });

  // Determine introspection setting
  const enableIntrospection =
    introspection ?? process.env.NODE_ENV !== 'production';

  // Build plugins array
  const plugins: ApolloServerPlugin<GraphQLContext>[] = [
    // Graceful shutdown
    ApolloServerPluginDrainHttpServer({ httpServer }),

    // Query complexity analysis
    createComplexityPlugin(schema, maxComplexity),

    // Operation logging
    createLoggingPlugin(),
  ];

  // Create Apollo Server
  const server = new ApolloServer<GraphQLContext>({
    schema,
    introspection: enableIntrospection,
    validationRules: [createDepthLimitRule(maxDepth)],
    plugins,
    formatError: (formattedError) => {
      // Log unexpected errors
      if (!formattedError.extensions?.code?.toString().match(/^(UNAUTHENTICATED|FORBIDDEN|BAD_USER_INPUT)$/)) {
        logger.error('GraphQL error:', formattedError.message);
      }

      // In production, don't expose internal error details
      if (process.env.NODE_ENV === 'production') {
        // Remove stacktrace and internal details
        const { extensions, ...rest } = formattedError;
        return {
          ...rest,
          extensions: {
            code: extensions?.code || 'INTERNAL_SERVER_ERROR',
          },
        };
      }

      return formattedError;
    },
  });

  return server;
}

// ============================================
// Express Middleware Setup
// ============================================

export interface GraphQLMiddlewareOptions {
  /** Express application */
  app: Express;

  /** Apollo Server instance */
  server: ApolloServer<GraphQLContext>;

  /** Database connection pool */
  pool: Pool;

  /** Path to mount GraphQL endpoint (default: /api/graphql) */
  path?: string;
}

/**
 * Mount GraphQL middleware on Express app
 */
export async function mountGraphQLMiddleware({
  app,
  server,
  pool,
  path = '/api/graphql',
}: GraphQLMiddlewareOptions): Promise<void> {
  // Start Apollo Server
  await server.start();

  // Create context factory
  const contextFactory = createContextFactory({ pool });

  // Mount Express middleware
  // GraphQL CORS origins - same resolution as the main app (CORS_ORIGINS in
  // production, any localhost port in development).
  const corsOrigins = resolveCorsOrigin();

  app.use(
    path,
    cors<Request>({
      origin: corsOrigins,
      credentials: true,
    }),
    express.json(),
    expressMiddleware(server, {
      context: async ({ req }) => {
        return contextFactory({ req });
      },
    })
  );

  logger.success(`GraphQL endpoint mounted at ${path}`);
  if (process.env.NODE_ENV !== 'production') {
    logger.info(`GraphQL Playground available at ${path}`);
  }
}

// ============================================
// Full Setup Helper
// ============================================

/**
 * Complete setup: create server and mount middleware.
 * Use this for simple setup in index.ts
 */
export async function setupGraphQL(
  app: Express,
  httpServer: http.Server,
  pool: Pool,
  options?: Partial<GraphQLServerOptions>
): Promise<ApolloServer<GraphQLContext>> {
  const server = await createGraphQLServer({
    pool,
    httpServer,
    ...options,
  });

  await mountGraphQLMiddleware({
    app,
    server,
    pool,
  });

  return server;
}
