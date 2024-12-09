// @author Petar Vitorac
// @date 2024-10-21

import { describe, bench, beforeEach, test } from 'vitest';
import { BPlusTree, MockBTree, OptimallyFilledBPlusTree, TwoThreeBTree, type BTreeConfig } from '../btree.mjs';
import { BLOCK_SIZE, PageTableFile, type BlockFile } from '../freeblockfile.mjs';
import type { ByteString } from '../bytestring.mjs';
import { MockFile, RealFile } from '../file.mjs';
import type { BTreeInterface } from '../btree.mjs';

function lattice(
  treeTypes: (new (
    config: BTreeConfig<string, string>,
    file: BlockFile,
    location: number,
  ) => BTreeInterface<string, string>)[],
  numElements: number[],
) {
  const arr = Array<{
    t: new (config: BTreeConfig<string, string>, file: BlockFile, location: number) => BTreeInterface<string, string>;
    n: number;
  }>(treeTypes.length * numElements.length);
  for (let i = 0; i < treeTypes.length; i++) {
    for (let j = 0; j < numElements.length; j++) {
      arr[i * numElements.length + j] = { t: treeTypes[i], n: numElements[j] };
    }
  }
  return arr;
}

describe.each(lattice([TwoThreeBTree, OptimallyFilledBPlusTree], [100, 1000, 10000]))('BTree', async ({ t, n }) => {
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
  let lastKey = '';

  for (let i = 0; i < n; i++) {
    const key = Math.random().toString();
    await tree.insert(key, 'test');
    lastKey = key;
  }

  bench(`insert and remove on ${t.name} with ${n} elements`, async () => {
    const key = Math.random().toString();
    await tree.insert(key, 'test');
    await tree.remove(key);
  });

  bench(`50 times next on ${t.name} with ${n} elements`, async () => {
    let [key, value, hint]: [string?, string?, number?] = [undefined, undefined, undefined];
    for (let i = 0; i < 100; i++) {
      [key, value, hint] = await tree.next(key, hint);
    }
  });

  bench(`50 times prev on ${t.name} with ${n} elements`, async () => {
    let [key, value, hint]: [string?, string?, number?] = [undefined, undefined, undefined];
    for (let i = 0; i < 100; i++) {
      [key, value, hint] = await tree.prev(key, hint);
    }
  });

  bench(`get on ${t.name} with ${n} elements`, async () => {
    await tree.get(lastKey);
  });
});
