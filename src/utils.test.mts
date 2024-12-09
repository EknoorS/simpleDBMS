import { describe, expect, test } from 'vitest';
import { lockAcquire, lockRelease, type AsyncLock } from './utils.mjs';

describe('AsyncLock', () => {
  test('correctly locks', async () => {
    let counter = 0;
    const timeouts: number[] = [];
    const N = 10;
    for (let i = 0; i < N; i++) timeouts.push(Math.random() * 10);
    timeouts[8] = 10;
    timeouts[9] = 0; // ensure there is always a race condition
    async function increment(i: number) {
      const pastC = counter;
      await new Promise((res, _rej) => setTimeout(res, timeouts[i]));
      counter = pastC + 1;
    }
    let promises: Promise<void>[] = [];

    // no locks
    for (let i = 0; i < N; i++) promises.push(increment(i));
    await Promise.all(promises);
    expect(counter).toBeLessThan(N);

    // with locks
    const lock: AsyncLock = [];
    async function incrementLocked(i: number) {
      await lockAcquire(lock);
      await increment(i);
      lockRelease(lock);
    }
    promises = [];
    counter = 0;
    for (let i = 0; i < N; i++) promises.push(incrementLocked(i));
    await Promise.all(promises);
    expect(counter).toBe(N);
  });
  test('error if overreleased', () => expect(() => lockRelease([])).toThrow());
});
