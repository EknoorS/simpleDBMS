// @author Petar Vitorac
// @date 2024-12-12

import { describe, bench } from 'vitest';
import { OldOFBPTree, OptimallyFilledBPlusTree, type BTreeConfig } from '../btree.mjs';
import { PageTableFile, type BlockFile } from '../freeblockfile.mjs';
import type { ByteString } from '../bytestring.mjs';
import { RealFile } from '../file.mjs';
import type { BTreeInterface } from '../btree.mjs';
import { randomBytes } from 'node:crypto';
import { constants, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

// 2 = optimizations
// 3 = bulk insert
const runId = 2;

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

const ns = [100, 300, 1000, 3000, 10000, 30000, 100000, 300000, 1000000];

describe.each(lattice([OptimallyFilledBPlusTree, OldOFBPTree], ns, [200]))('BTree', async ({ t, n, k }) => {
  function keyFromSeed(keySeed: string): string {
    return keySeed;
  }

  let toAdd = n;
  let realFile: RealFile;
  console.log(`./assets/test/${t.name}_${n}_${k}_${runId}`);
  let existingFile = false;
  if (existsSync(`./assets/test/${t.name}_${n}_${k}_${runId}`)) existingFile = true;

  if (existingFile) {
    realFile = new RealFile(`./assets/test/${t.name}_${n}_${k}_${runId}`);
    await realFile.open();
  } else if (n === ns[0]) {
    realFile = new RealFile(`./assets/test/${t.name}_${n}_${k}_${runId}`);
    await realFile.create();
  } else {
    await copyFile(
      `./assets/test/${t.name}_${ns[ns.indexOf(n) - 1]}_${k}_${runId}`,
      `./assets/test/${t.name}_${n}_${k}_${runId}`,
      constants.COPYFILE_FICLONE,
    );
    toAdd -= ns[ns.indexOf(n) - 1];
    realFile = new RealFile(`./assets/test/${t.name}_${n}_${k}_${runId}`);
    await realFile.open();
  }

  const file = await PageTableFile.open(realFile);
  const btreeLocation = 0;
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

  const keySeeds: Array<string> = [];
  const numSeedsInMem = Math.min(toAdd, 500);

  if (!existingFile) {
    for (let i = 0; i < toAdd; i++) {
      const keySeed = randomBytes(k / 2).toString('hex');
      const key = keyFromSeed(keySeed);
      try {
        await tree.insert(key, 'test');
        if (i < numSeedsInMem) keySeeds.push(keySeed);
      } catch {
        i--;
      }
    }

    await file.commit();
  } else {
    for (let i = 0; i < numSeedsInMem; i++) {
      const next = await tree.next(randomBytes(k / 2).toString());
      if (next === undefined) {
        i--;
        continue;
      }
      keySeeds.push(next[0]);
    }
  }

  bench(`insert_${t.name}_${k} ${n}`, async () => {
    const key1 = keyFromSeed(randomBytes(k / 2).toString('hex'));
    try {
      await tree.insert(key1, 'test');
    } catch {
      /* empty */
    }
  });

  bench(`remove_${t.name}_${k} ${n}`, async () => {
    const key2 = keyFromSeed(keySeeds[Math.round(Math.random() * (numSeedsInMem - 1))]);
    try {
      await tree.remove(key2);
    } catch {
      /* empty */
    }
  });

  bench(`next_${t.name}_${k} ${n}`, async () => {
    let [key, _, hint]: [string?, string?, number?] = [undefined, undefined, undefined];
    for (let i = 0; i < 100; i++) {
      [key, _, hint] = await tree.next(key, hint);
    }
  });

  bench(`prev_${t.name}_${k} ${n}`, async () => {
    let [key, _, hint]: [string?, string?, number?] = [undefined, undefined, undefined];
    for (let i = 0; i < 100; i++) {
      [key, _, hint] = await tree.prev(key, hint);
    }
  });

  bench(`next-nohint_${t.name}_${k} ${n}`, async () => {
    let key: string | undefined = undefined;
    for (let i = 0; i < 100; i++) {
      [key] = await tree.next(key);
    }
  });

  bench(`prev-nohint_${t.name}_${k} ${n}`, async () => {
    let key: string | undefined = undefined;
    for (let i = 0; i < 100; i++) {
      [key] = await tree.prev(key);
    }
  });

  bench(`get_${t.name}_${k} ${n}`, async () => {
    await tree.get(keyFromSeed(keySeeds[Math.round(Math.random() * (numSeedsInMem - 1))]));
  });
});
