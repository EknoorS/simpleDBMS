// @author Petar Vitorac
// @date 2024-12-12

import { describe, bench } from 'vitest';
import { OptimallyFilledBPlusTree, type BTreeConfig } from '../btree.mjs';
import { PageTableFile /*type BlockFile*/ } from '../freeblockfile.mjs';
import type { ByteString } from '../bytestring.mjs';
import { RealFile } from '../file.mjs';
import { randomBytes } from 'node:crypto';

function lattice(numElements: number[], keyLengths: number[]) {
  const arr = Array<{
    n: number;
    k: number;
  }>(numElements.length * keyLengths.length);
  for (let j = 0; j < numElements.length; j++) {
    for (let h = 0; h < keyLengths.length; h++) {
      arr[j * keyLengths.length + h] = {
        n: numElements[j],
        k: keyLengths[h],
      };
    }
  }

  return arr;
}

const ns = [1, 200000, 400000, 600000, 800000, 1000000];

describe.each(lattice(ns, [200]))('BTree', async ({ n, k }) => {
  const realFile = new RealFile(`./assets/test/${Math.random()}`);
  await realFile.create();

  const file = await PageTableFile.open(realFile);
  const btreeLocation = 0;
  const config = new (class implements BTreeConfig<string, string> {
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
  })();
  const tree = new OptimallyFilledBPlusTree(config, file, btreeLocation);

  let keySeeds: Array<string> = [];

  const buf = Buffer.alloc((k + 1 + 5) * n);

  for (let i = 0; i < n; i++) {
    const key = randomBytes(k / 2).toString('hex');
    try {
      keySeeds.push(key);
    } catch {
      i--;
    }
  }

  keySeeds = keySeeds.sort((a, b) => a.localeCompare(b));

  for (let i = 0; i < n; i++) {
    config.keyToBytes(keySeeds[i]).copy(buf, i * (k + 1 + 5));
    config.valueToBytes('test').copy(buf, i * (k + 1 + 5) + k + 1);
  }

  bench(`bulkinsert_OFBT_${k} ${n}`, async () => {
    await tree.bulkInsert(buf);
  });
});
