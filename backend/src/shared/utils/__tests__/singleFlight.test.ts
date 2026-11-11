/// <reference types="jest" />

import { createSingleFlight } from '../singleFlight';

/** A promise plus its resolvers, so tests control exactly when work settles. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createSingleFlight', () => {
  it('runs the work once for concurrent callers on the same key', async () => {
    const run = createSingleFlight<string>();
    const d = deferred<string>();
    const work = jest.fn(() => d.promise);

    const a = run('k', work);
    const b = run('k', work);
    const c = run('k', work);
    expect(run.size()).toBe(1);

    d.resolve('value');

    expect(await Promise.all([a, b, c])).toEqual(['value', 'value', 'value']);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('keeps different keys independent', async () => {
    const run = createSingleFlight<string>();
    const work = jest.fn(async (v: string) => v);

    const [x, y] = await Promise.all([run('a', () => work('a')), run('b', () => work('b'))]);

    expect([x, y]).toEqual(['a', 'b']);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('shares a rejection with every waiter without memoizing it', async () => {
    const run = createSingleFlight<string>();
    const d = deferred<string>();
    const boom = new Error('upstream down');

    const a = run('k', () => d.promise);
    const b = run('k', () => d.promise);
    d.reject(boom);

    await expect(a).rejects.toBe(boom);
    await expect(b).rejects.toBe(boom);

    // The failure must not be cached — the next caller does real work.
    expect(run.size()).toBe(0);
    await expect(run('k', async () => 'recovered')).resolves.toBe('recovered');
  });

  it('releases the key after settling so later callers re-run', async () => {
    const run = createSingleFlight<number>();
    const work = jest.fn(async () => 1);

    await run('k', work);
    await run('k', work);

    expect(work).toHaveBeenCalledTimes(2);
    expect(run.size()).toBe(0);
  });

  it('converts a synchronous throw into a rejection and clears the entry', async () => {
    // Without the async wrapper, run() would throw at the call site instead of
    // returning a rejected promise — so callers would need try/catch as well as
    // await. (No entry is stranded either way: work() runs before the map set.)
    const run = createSingleFlight<number>();

    await expect(
      run('k', () => {
        throw new Error('sync boom');
      })
    ).rejects.toThrow('sync boom');

    expect(run.size()).toBe(0);
    await expect(run('k', async () => 7)).resolves.toBe(7);
  });

  it('starts a fresh entry for a call made after the previous one finished', async () => {
    const run = createSingleFlight<string>();
    const first = deferred<string>();
    const second = deferred<string>();

    const a = run('k', () => first.promise);
    first.resolve('first');
    await a;

    const b = run('k', () => second.promise);
    expect(run.size()).toBe(1);
    second.resolve('second');
    await expect(b).resolves.toBe('second');
  });

});
