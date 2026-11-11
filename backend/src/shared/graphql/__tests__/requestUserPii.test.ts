/// <reference types="jest" />

/**
 * GraphQL is the SECOND door to the PII leak the REST guards close.
 *
 * `requestsPiiLeak.test.ts` and `tvRequestsPiiLeak.test.ts` only exercise the
 * Express routes. But `RequestUser` is the `requestedBy` type on every request
 * shape, and those queries are reachable by any authenticated user — including
 * `Movie.anyRequest` and the tvshow equivalents, which exist specifically to
 * return *other users'* requests. Put an `email` field back on this type and
 * every authenticated user can enumerate every household member's address
 * again, exactly as before the fix.
 *
 * The schema is the chokepoint: GraphQL will not serialize a field the schema
 * does not declare, so a resolver that starts emitting `email: row.email`
 * cannot leak while this assertion holds. That makes this one test the guard
 * for the whole GraphQL surface.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { parse, Kind, type ObjectTypeDefinitionNode } from 'graphql';

const requestUserType = (): ObjectTypeDefinitionNode => {
  const sdl = readFileSync(join(__dirname, '..', 'schema', 'request.graphql'), 'utf-8');
  const node = parse(sdl).definitions.find(
    (d): d is ObjectTypeDefinitionNode =>
      d.kind === Kind.OBJECT_TYPE_DEFINITION && d.name.value === 'RequestUser'
  );
  if (!node) throw new Error('RequestUser type not found in request.graphql');
  return node;
};

const fieldNames = (node: ObjectTypeDefinitionNode) =>
  (node.fields ?? []).map(f => f.name.value);

describe('GraphQL RequestUser does not expose requestor PII', () => {
  it('has no email field', () => {
    expect(fieldNames(requestUserType())).not.toContain('email');
  });

  it('exposes no other contact-address-shaped field', () => {
    const suspicious = fieldNames(requestUserType()).filter(n =>
      /mail|phone|address/i.test(n)
    );
    expect(suspicious).toEqual([]);
  });

  it('still exposes the non-sensitive identity fields clients rely on', () => {
    // Guards against this test passing vacuously if the type is gutted or
    // renamed: clients identify a requester by username.
    expect(fieldNames(requestUserType())).toEqual(
      expect.arrayContaining(['id', 'username'])
    );
  });
});
