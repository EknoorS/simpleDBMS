// @author Petar Vitorac
// @date 2024-10-21

import { describe, bench } from 'vitest';
import { OptimallyFilledBPlusTree, TwoThreeBTree, type BTreeConfig } from '../btree.mjs';
import { BLOCK_SIZE, PageTableFile, type BlockFile } from '../freeblockfile.mjs';
import type { ByteString } from '../bytestring.mjs';
import { RealFile } from '../file.mjs';
import type { BTreeInterface } from '../btree.mjs';

function lattice(
  treeTypes: (new (
    config: BTreeConfig<string, string>,
    file: BlockFile,
    location: number,
  ) => BTreeInterface<string, string>)[],
  numElements: number[],
  keyLengths: number[],
) {
  const arr = Array<{
    t: new (config: BTreeConfig<string, string>, file: BlockFile, location: number) => BTreeInterface<string, string>;
    n: number;
    k: number;
  }>(treeTypes.length * numElements.length);
  for (let i = 0; i < treeTypes.length; i++) {
    for (let j = 0; j < numElements.length; j++) {
      for (let h = 0; h < keyLengths.length; h++) {
        arr[(i * numElements.length + j) * keyLengths.length + h] = {
          t: treeTypes[i],
          n: numElements[j],
          k: keyLengths[h],
        };
      }
    }
  }

  return arr;
}

describe.each(lattice([TwoThreeBTree, OptimallyFilledBPlusTree], [100, 1000, 10000], [10, 500]))(
  'BTree',
  async ({ t, n, k }) => {
    function keyFromSeed(keySeed: number): string {
      return Math.floor(keySeed * 1e10)
        .toString()
        .repeat(k / 10);
    }

    const realFile = new RealFile('./assets/test/' + Math.random().toString());
    await realFile.create();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);
    const tree = new t(
      new (class implements BTreeConfig<string, string> {
        compareKeys(key1: string, key2: string): number {
          return key1.localeCompare(key2);
        }

        keyToBytes(key: string): ByteString {
          return Buffer.from(key + '\u0000') as ByteString;
        }

        valueToBytes(value: string): ByteString {
          return Buffer.from(value + '\u0000') as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [string, number] {
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      file,
      btreeLocation,
    );

    const keySeeds = Array<number>(n);

    for (let i = 0; i < n; i++) {
      const keySeed = Math.random();
      keySeeds[i] = keySeed;
      const key = keyFromSeed(keySeed);
      await tree.insert(key, 'test');
    }

    bench(`insert and remove on ${t.name} with ${n} elements of length ${k}`, async () => {
      const key1 = keyFromSeed(Math.random());
      const key2 = keyFromSeed(keySeeds[Math.round(Math.random() * (n - 1))]);
      await tree.insert(key1, 'test');
      await tree.remove(key2);

      // revert
      await tree.insert(key2, 'test');
      await tree.remove(key1);
    });

    bench(`50 times next with hint on ${t.name} with ${n} elements of length ${k}`, async () => {
      let [key, _, hint]: [string?, string?, number?] = [undefined, undefined, undefined];
      for (let i = 0; i < 100; i++) {
        [key, _, hint] = await tree.next(key, hint);
      }
    });

    bench(`50 times prev with hint on ${t.name} with ${n} elements of length ${k}`, async () => {
      let [key, _, hint]: [string?, string?, number?] = [undefined, undefined, undefined];
      for (let i = 0; i < 100; i++) {
        [key, _, hint] = await tree.prev(key, hint);
      }
    });

    bench(`50 times next without hint on ${t.name} with ${n} elements of length ${k}`, async () => {
      let key: string | undefined = undefined;
      for (let i = 0; i < 100; i++) {
        [key] = await tree.next(key);
      }
    });

    bench(`50 times prev without hint on ${t.name} with ${n} elements of length ${k}`, async () => {
      let key: string | undefined = undefined;
      for (let i = 0; i < 100; i++) {
        [key] = await tree.prev(key);
      }
    });

    bench(`get on ${t.name} with ${n} elements of length ${k}`, async () => {
      await tree.get(keyFromSeed(keySeeds[Math.round(Math.random() * (n - 1))]));
    });
  },
);
