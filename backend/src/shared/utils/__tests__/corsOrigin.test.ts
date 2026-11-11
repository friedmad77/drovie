import { resolveCorsOrigin, corsOriginForResponse, isUsingDefaultAllowlist } from '../corsOrigin';

/** Exercise the development branch, which is a callback rather than a list. */
const allows = (origin: string | undefined, env: NodeJS.ProcessEnv): boolean => {
  const resolved = resolveCorsOrigin(env);
  if (typeof resolved !== 'function') {
    throw new Error('expected a callback origin resolver in development');
  }
  let allowed: boolean | undefined;
  resolved(origin, (_err, result) => {
    allowed = result as boolean;
  });
  return allowed === true;
};

const DEV = { NODE_ENV: 'development' } as NodeJS.ProcessEnv;

describe('resolveCorsOrigin', () => {
  describe('development', () => {
    it('allows the conventional dev server port', () => {
      expect(allows('http://localhost:3000', DEV)).toBe(true);
    });

    it('allows whatever port Vite fell back to when 3000 was taken', () => {
      // The regression: dev CORS was pinned to :3000, so a frontend on :3004
      // had every preflight rejected and every API response dropped.
      expect(allows('http://localhost:3004', DEV)).toBe(true);
      expect(allows('http://localhost:5173', DEV)).toBe(true);
      expect(allows('http://127.0.0.1:3004', DEV)).toBe(true);
    });

    it('allows requests with no Origin header', () => {
      expect(allows(undefined, DEV)).toBe(true);
    });

    it('still rejects non-localhost origins', () => {
      expect(allows('http://evil.com', DEV)).toBe(false);
      // Must not match on a localhost-looking prefix or suffix.
      expect(allows('http://localhost.evil.com', DEV)).toBe(false);
      expect(allows('http://notlocalhost:3000', DEV)).toBe(false);
      expect(allows('http://localhost:3000.evil.com', DEV)).toBe(false);
    });

    it('rejects the origin-spoofing vectors the anchors exist to stop', () => {
      // These lock in the ^...$ anchors against a future regex edit.
      expect(allows('null', DEV)).toBe(false);
      expect(allows('file://', DEV)).toBe(false);
      expect(allows('http://localhost@evil.com', DEV)).toBe(false);
      expect(allows('http://user@localhost:3000', DEV)).toBe(false);
      expect(allows('http://evil.localhost', DEV)).toBe(false);
      expect(allows('http://localhost:3000/', DEV)).toBe(false);
      // JS `$` has no trailing-newline exception, unlike some regex engines.
      expect(allows('http://localhost:3000\nhttp://evil.com', DEV)).toBe(false);
    });
  });

  describe('test environment', () => {
    // CI runs the backend suite with NODE_ENV=test. Pinning this means dropping
    // 'test' from PERMISSIVE_ENVS fails loudly rather than silently changing
    // what any future CORS integration test observes.
    const env = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;

    it('is permissive, like development', () => {
      expect(allows('http://localhost:3004', env)).toBe(true);
      expect(allows('http://evil.com', env)).toBe(false);
    });
  });

  describe('unrecognized NODE_ENV', () => {
    // A deployed container that loses NODE_ENV must not fall into the
    // permissive any-localhost-port branch.
    it.each(['', 'staging', 'Production', 'prod', undefined])(
      'uses the strict allowlist when NODE_ENV is %p',
      (nodeEnv) => {
        const env = {
          ...(nodeEnv === undefined ? {} : { NODE_ENV: nodeEnv }),
          CORS_ORIGINS: 'https://a.example',
        } as NodeJS.ProcessEnv;

        expect(typeof resolveCorsOrigin(env)).not.toBe('function');
        expect(resolveCorsOrigin(env)).toEqual(['https://a.example']);
        expect(corsOriginForResponse(['http://localhost:3004'], env)).toBe('https://a.example');
      }
    );
  });

  describe('production', () => {
    it('uses the explicit CORS_ORIGINS allowlist', () => {
      expect(
        resolveCorsOrigin({
          NODE_ENV: 'production',
          CORS_ORIGINS: 'https://a.example, https://b.example',
        } as NodeJS.ProcessEnv)
      ).toEqual(['https://a.example', 'https://b.example']);
    });

    it('falls back to http://localhost when CORS_ORIGINS is unset', () => {
      expect(resolveCorsOrigin({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toEqual([
        'http://localhost',
      ]);
    });

    it('treats a set-but-empty CORS_ORIGINS as unset', () => {
      // CI writes `CORS_ORIGINS=$CORS_ORIGINS` unconditionally, so a blank
      // secret lands here. `?.` short-circuits only on nullish, so the naive
      // expression yields [''] — an allowlist that matches nothing.
      for (const value of ['', '   ', ',', ' , ']) {
        expect(
          resolveCorsOrigin({ NODE_ENV: 'production', CORS_ORIGINS: value } as NodeJS.ProcessEnv)
        ).toEqual(['http://localhost']);
      }
    });

    it('drops blank entries from a partially-populated allowlist', () => {
      expect(
        resolveCorsOrigin({
          NODE_ENV: 'production',
          CORS_ORIGINS: 'https://a.example,,  ,https://b.example',
        } as NodeJS.ProcessEnv)
      ).toEqual(['https://a.example', 'https://b.example']);
    });

    it('does not accept arbitrary localhost ports', () => {
      const resolved = resolveCorsOrigin({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://a.example',
      } as NodeJS.ProcessEnv);
      expect(typeof resolved).not.toBe('function');
      expect(resolved).not.toContain('http://localhost:3004');
    });
  });
});

describe('isUsingDefaultAllowlist', () => {
  it('is true when a deployed environment has no configured origins', () => {
    for (const value of [undefined, '', '   ', ',']) {
      const env = {
        NODE_ENV: 'production',
        ...(value === undefined ? {} : { CORS_ORIGINS: value }),
      } as NodeJS.ProcessEnv;
      expect(isUsingDefaultAllowlist(env)).toBe(true);
    }
  });

  it('is false once any origin is configured', () => {
    expect(
      isUsingDefaultAllowlist({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://a.example',
      } as NodeJS.ProcessEnv)
    ).toBe(false);
  });

  it('is false in development, which ignores the allowlist entirely', () => {
    expect(isUsingDefaultAllowlist(DEV)).toBe(false);
    expect(isUsingDefaultAllowlist({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe('corsOriginForResponse', () => {
  const PROD = {
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://a.example,https://b.example',
  } as NodeJS.ProcessEnv;

  it('echoes the first allowed candidate, in priority order', () => {
    expect(corsOriginForResponse(['https://b.example'], PROD)).toBe('https://b.example');
    expect(corsOriginForResponse(['https://a.example', 'https://b.example'], PROD)).toBe(
      'https://a.example'
    );
  });

  it('falls through to a later candidate when the first is not allowed', () => {
    // The image-proxy case: <img> sends no Origin, so the Referer-derived
    // origin is the one that has to match.
    expect(corsOriginForResponse([undefined, 'https://b.example'], PROD)).toBe('https://b.example');
    expect(corsOriginForResponse(['http://evil.com', 'https://a.example'], PROD)).toBe(
      'https://a.example'
    );
  });

  it('never echoes a candidate that failed the check', () => {
    expect(corsOriginForResponse(['http://evil.com'], PROD)).toBe('https://a.example');
    expect(corsOriginForResponse(['http://evil.com', 'http://also-evil.com'], PROD)).toBe(
      'https://a.example'
    );
    expect(corsOriginForResponse(['http://localhost:3004'], PROD)).toBe('https://a.example');
  });

  it('returns the default when there are no candidates at all', () => {
    expect(corsOriginForResponse([], PROD)).toBe('https://a.example');
    expect(corsOriginForResponse([undefined, undefined], PROD)).toBe('https://a.example');
  });

  it('echoes any localhost port in development, including via Referer', () => {
    expect(corsOriginForResponse(['http://localhost:3004'], DEV)).toBe('http://localhost:3004');
    expect(corsOriginForResponse([undefined, 'http://localhost:3004'], DEV)).toBe(
      'http://localhost:3004'
    );
  });

  it('falls back to the dev default when nothing matches in development', () => {
    expect(corsOriginForResponse(['http://evil.com'], DEV)).toBe('http://localhost:3000');
    expect(corsOriginForResponse([], DEV)).toBe('http://localhost:3000');
  });

  it('never returns the dev localhost default from a deployed environment', () => {
    // The old bug: a local `NODE_ENV !== 'production'` check meant a staging or
    // NODE_ENV-less container still advertised http://localhost:3000.
    for (const nodeEnv of ['production', 'staging', '']) {
      const env = { NODE_ENV: nodeEnv, CORS_ORIGINS: 'https://a.example' } as NodeJS.ProcessEnv;
      expect(corsOriginForResponse(['http://evil.com'], env)).toBe('https://a.example');
      expect(corsOriginForResponse([], env)).toBe('https://a.example');
    }
  });

  it('always returns a non-empty string, so setHeader can never throw', () => {
    // res.setHeader(name, undefined) throws ERR_HTTP_INVALID_HEADER_VALUE.
    for (const env of [DEV, PROD, {} as NodeJS.ProcessEnv]) {
      const value = corsOriginForResponse([undefined], env);
      expect(typeof value).toBe('string');
      expect(value.length).toBeGreaterThan(0);
    }
  });
});
