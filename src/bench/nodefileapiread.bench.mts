import { randomInt } from 'node:crypto';
import { open } from 'node:fs/promises';
import { bench, describe, expect } from 'vitest';
import { BLOCK_SIZE } from '../freeblockfile.mjs';
import { openSync, readSync } from 'node:fs';
import { execSync } from 'node:child_process';
describe.sequential.skip('Node.js file API read', async () => {
  execSync('head -c 1M </dev/urandom >./assets/test/random1M.bin');
  const file = await open('./assets/test/random1M.bin');
  const fileSync = openSync('./assets/test/random1M.bin', 'r');
  const size = (await file.stat()).size;
  expect(size).toBe(1024 * 1024);
  const nblocks = size / BLOCK_SIZE;
  const nInts = 2;
  bench('Random warmup', async () => {
    const blk = randomInt(nblocks);
    const buf = Buffer.alloc(BLOCK_SIZE);
    for (let i = 0; i < nInts; i++) {
      randomInt(BLOCK_SIZE / 8);
    }
    await file.read(buf, 0, BLOCK_SIZE, blk * BLOCK_SIZE);
  });
  bench(`Random 64 bits, ${nInts} times`, async () => {
    const blk = randomInt(nblocks);
    const buf = Buffer.alloc(BLOCK_SIZE);
    for (let i = 0; i < nInts; i++) {
      const offset = randomInt(BLOCK_SIZE / 8) * 8;
      await file.read(buf, offset, 8, blk * BLOCK_SIZE + offset);
    }
  });
  bench(`Random ${BLOCK_SIZE} bytes`, async () => {
    const blk = randomInt(nblocks);
    const buf = Buffer.alloc(BLOCK_SIZE);
    for (let i = 0; i < nInts; i++) {
      randomInt(BLOCK_SIZE / 8);
    }
    await file.read(buf, 0, BLOCK_SIZE, blk * BLOCK_SIZE);
  });
  bench.skip(`Random ${BLOCK_SIZE} bytes sync`, () => {
    const blk = randomInt(nblocks);
    const buf = Buffer.alloc(BLOCK_SIZE);
    for (let i = 0; i < nInts; i++) {
      randomInt(BLOCK_SIZE / 8);
    }
    readSync(fileSync, buf, 0, BLOCK_SIZE, blk * BLOCK_SIZE);
  });
  bench(`Random ${BLOCK_SIZE * 16} bytes`, async () => {
    const BLOCK_SIZE2 = BLOCK_SIZE * 16;
    const blk = randomInt(nblocks / 16);
    const buf = Buffer.alloc(BLOCK_SIZE2);
    for (let i = 0; i < nInts; i++) {
      randomInt(BLOCK_SIZE2 / 8);
    }
    await file.read(buf, 0, BLOCK_SIZE2, blk * BLOCK_SIZE2);
  });
  bench(`Random ${BLOCK_SIZE * 256} bytes`, async () => {
    const BLOCK_SIZE2 = BLOCK_SIZE * 256;
    const blk = randomInt(nblocks / 256);
    const buf = Buffer.alloc(BLOCK_SIZE2);
    for (let i = 0; i < nInts; i++) {
      randomInt(BLOCK_SIZE2 / 8);
    }
    await file.read(buf, 0, BLOCK_SIZE2, blk * BLOCK_SIZE2);
  });
  bench(`Random 64 bits, ${nInts} times (block-cached)`, async () => {
    const blk = randomInt(nblocks);
    const buf = Buffer.alloc(BLOCK_SIZE);
    const cache = Buffer.alloc(BLOCK_SIZE);
    await file.read(buf, 0, BLOCK_SIZE, blk * BLOCK_SIZE);
    for (let i = 0; i < nInts; i++) {
      const offset = randomInt(BLOCK_SIZE / 8) * 8;
      cache.copy(buf, offset, offset, offset + 8);
    }
  });
});

describe.sequential('Node.js file API read 2', async () => {
  execSync('head -c 1M </dev/urandom >./assets/test/random1M.bin');
  const file = await open('./assets/test/random1M.bin');
  const fileSync = openSync('./assets/test/random1M.bin', 'r');
  const size = (await file.stat()).size;
  expect(size).toBe(1024 * 1024);
  const nblocks = size / BLOCK_SIZE;
  const nReads = 100;
  bench(`Random ${BLOCK_SIZE} bytes`, async () => {
    const buf = Buffer.alloc(BLOCK_SIZE);
    for (let i = 0; i < nReads; i++) {
      const blk = randomInt(nblocks);
      await file.read(buf, 0, BLOCK_SIZE, blk * BLOCK_SIZE);
    }
  });
  bench(`Random ${BLOCK_SIZE} bytes concurrent`, async () => {
    const buf = Buffer.alloc(BLOCK_SIZE);
    const promises = new Array<ReturnType<typeof file.read>>(nReads);
    for (let i = 0; i < nReads; i++) {
      const blk = randomInt(nblocks);
      promises[i] = file.read(buf, 0, BLOCK_SIZE, blk * BLOCK_SIZE);
    }
    await Promise.all(promises);
  });
  bench(`Random ${BLOCK_SIZE} bytes sync`, () => {
    const buf = Buffer.alloc(BLOCK_SIZE);
    for (let i = 0; i < nReads; i++) {
      const blk = randomInt(nblocks);
      readSync(fileSync, buf, 0, BLOCK_SIZE, blk * BLOCK_SIZE);
    }
  });
});
