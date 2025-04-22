// @author Vladislav Morozov
// @date 2024-10-21

import { describe, expect, it } from 'vitest';
import { DEFAULT_EMBEDDING_DIM, embed, embed1, EMBEDDING_DIM, makeRawDBChunk } from './ollama-api.mjs';

describe('embed1', () => {
  it('gives unique vectors for different words', async () => {
    const e1 = await embed1('first');
    const e2 = await embed1('apple');
    expect(e1).not.toEqual(e2);
  });
  it('gives normalized vectors', async () => {
    const e = await embed1('apple');
    expect(e.reduce((p, c) => p + c * c, 0)).toBeCloseTo(1);
  });
  it('gives vectors of correct length', async () => {
    const e = await embed1('apple');
    expect(e.length).toBe(DEFAULT_EMBEDDING_DIM);
  });
}, 10000);

describe('embed', () => {
  it('is the same as running embed1 multiple times', async () => {
    const e1 = await embed1('first');
    const e2 = await embed1('apple');
    const ee = await embed(['first', 'apple']);
    expect(ee[0]).toEqual(e1);
    expect(ee[1]).toEqual(e2);
  });
}, 10000);

describe('makeRawDBChunk', () => {
  it('only changes the data type and flattens', async () => {
    const ee = await embed1('first');
    const db = makeRawDBChunk(ee);
    expect(db.length).toEqual(EMBEDDING_DIM * 4);
    let norm = 0;
    for (let i = 0; i < EMBEDDING_DIM - 1; i++) {
      expect(db.readFloatLE(i * 4) / db.readFloatLE((i + 1) * 4)).toBeCloseTo(ee[i] / ee[i + 1]);
      norm += db.readFloatLE(i * 4) ** 2;
    }
    expect(norm).toBeLessThan(1 + 0.05); // Due to a lot of calculations, 5% tolerance
    expect(norm).toBeGreaterThan(1 - 0.05);
  });
});
