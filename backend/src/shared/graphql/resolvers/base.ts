/**
 * Base GraphQL Resolvers
 *
 * Contains foundational resolvers including:
 * - Health check query
 * - Custom scalar resolvers
 * - Placeholder mutation
 */

import { GraphQLScalarType, Kind } from 'graphql';

// ============================================
// Custom Scalars
// ============================================

/**
 * DateTime scalar for ISO 8601 date strings
 */
const DateTimeScalar = new GraphQLScalarType({
  name: 'DateTime',
  description: 'ISO 8601 date-time string',

  serialize(value: unknown): string {
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (typeof value === 'string') {
      return value;
    }
    throw new Error('DateTime cannot represent non-date value');
  },

  parseValue(value: unknown): Date {
    if (typeof value === 'string') {
      const date = new Date(value);
      if (isNaN(date.getTime())) {
        throw new Error('Invalid DateTime format');
      }
      return date;
    }
    throw new Error('DateTime must be a string');
  },

  parseLiteral(ast): Date {
    if (ast.kind === Kind.STRING) {
      const date = new Date(ast.value);
      if (isNaN(date.getTime())) {
        throw new Error('Invalid DateTime format');
      }
      return date;
    }
    throw new Error('DateTime must be a string');
  },
});

/**
 * JSONObject scalar for arbitrary JSON objects
 * Used for flexible key-value data like requestedEpisodes: { "1": [1,2,3], "2": [1,2] }
 */
const JSONObjectScalar = new GraphQLScalarType({
  name: 'JSONObject',
  description: 'Arbitrary JSON object',

  serialize(value: unknown): unknown {
    return value;
  },

  parseValue(value: unknown): unknown {
    if (typeof value === 'object' && value !== null) {
      return value;
    }
    if (typeof value === 'string') {
      try {
        return JSON.parse(value);
      } catch {
        throw new Error('Invalid JSON string');
      }
    }
    throw new Error('JSONObject must be an object');
  },

  parseLiteral(ast): unknown {
    if (ast.kind === Kind.OBJECT) {
      // Convert AST object to plain object
      const obj: Record<string, unknown> = {};
      for (const field of ast.fields) {
        obj[field.name.value] = parseLiteralValue(field.value);
      }
      return obj;
    }
    throw new Error('JSONObject must be an object literal');
  },
});

/**
 * Helper to parse literal values from GraphQL AST
 */
 
function parseLiteralValue(ast: any): unknown {
  switch (ast.kind) {
    case Kind.STRING:
    case Kind.BOOLEAN:
      return ast.value;
    case Kind.INT:
    case Kind.FLOAT:
      return Number(ast.value);
    case Kind.LIST:
      return (ast.values || []).map((v: unknown) => parseLiteralValue(v));
    case Kind.OBJECT: {
      const obj: Record<string, unknown> = {};
      for (const field of ast.fields || []) {
        obj[field.name.value] = parseLiteralValue(field.value);
      }
      return obj;
    }
    case Kind.NULL:
      return null;
    default:
      return null;
  }
}

// ============================================
// Query Resolvers
// ============================================

const queryResolvers = {
  /**
   * Health check endpoint to verify GraphQL is operational
   */
  health: () => ({
    status: 'healthy',
    timestamp: new Date(),
    version: '0.1.0', // Phase 0 foundations
  }),
};

// ============================================
// Mutation Resolvers
// ============================================

const mutationResolvers = {
  /**
   * Placeholder mutation for Phase 0
   * Real mutations will be added in subsequent phases
   */
  _placeholder: () => true,
};

// ============================================
// Export Combined Resolvers
// ============================================

export const baseResolvers = {
  // Custom scalars
  DateTime: DateTimeScalar,
  JSONObject: JSONObjectScalar,

  // Root types
  Query: queryResolvers,
  Mutation: mutationResolvers,
};
