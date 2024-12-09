// @author Vladislav Morozov
// @date 2024-12-9

import { bench, describe } from 'vitest';
import { RealFile } from '../file.mjs';
import { BLOCK_SIZE, PageTableFile, type BlockFile } from '../freeblockfile.mjs';
import type { ByteString } from '../bytestring.mjs';
import { constants, copyFile } from 'node:fs/promises';

describe.each([1, 10, 100, 1000])('AWRF', (n) => {
  let fbf: BlockFile;
  bench(
    `AWRF n=${n}`,
    async () => {
      const a = await fbf.alloc();
      await fbf.write(a, Buffer.from('1'));
      const ans = await fbf.read(a, 1);
      if (ans.toString() !== '1') throw new Error(`${ans.toString()} == 1`);
      await fbf.free(a);
    },
    {
      setup: async () => {
        if (fbf === undefined) {
          const file = new RealFile(`./assets/test/fbfbench.dat`);
          await file.create();
          await file.truncate(0);
          fbf = await PageTableFile.open(file);
          for (let i = 0; i < n; i++) {
            await fbf.alloc();
          }
          await fbf.commit();
        }
      },
    },
  );
});
describe.each([1, 10, 100, 1000])('AWCRFC', (n) => {
  let fbf: BlockFile;
  bench(
    `AWCRFC n=${n}`,
    async () => {
      const a = await fbf.alloc();
      await fbf.write(a, Buffer.from('1'));
      await fbf.commit();
      const ans = await fbf.read(a, 1);
      if (ans.toString() !== '1') throw new Error(`${ans.toString()} == 1`);
      await fbf.free(a);
      await fbf.commit();
    },
    {
      setup: async () => {
        if (fbf === undefined) {
          const file = new RealFile(`./assets/test/fbfbench.dat`);
          await file.create();
          await file.truncate(0);
          fbf = await PageTableFile.open(file);
          for (let i = 0; i < n; i++) {
            await fbf.alloc();
          }
          await fbf.commit();
        }
      },
    },
  );
});
const file = new RealFile(`./assets/test/fbfbench2o.dat`);
await file.create();
await file.truncate(0);
const fbf = await PageTableFile.open(file);
const blockFile = fbf;
const a15: number[] = [];
for (let i = 0; i < 10000; i++) {
  const a = await blockFile.alloc(8);
  a15.push(a);
}
await blockFile.commit();
const a15Shuffled = a15.slice();
let i = a15Shuffled.length;
while (i !== 0) {
  const j = Math.floor(Math.random() * i);
  i--;
  const tmp = a15Shuffled[i];
  a15Shuffled[i] = a15Shuffled[j];
  a15Shuffled[j] = tmp;
}
// Shufle blocks in the file. The double commit will very easily move them back to the first half of the file.
const buf = Buffer.alloc(BLOCK_SIZE) as ByteString;
for (const a of a15Shuffled) await blockFile.write(a, buf);
await blockFile.commit();
await blockFile.commit();

describe.each([1, 10, 100, 1000])('commit', (n) => {
  bench(
    `commit n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        await copyFile(`./assets/test/fbfbench2o.dat`, `./assets/test/fbfbench.dat`, constants.COPYFILE_FICLONE);
        const file = new RealFile(`./assets/test/fbfbench.dat`);
        await file.open();
        const fbf = await PageTableFile.open(file);
        // Free to create holes and make only 1 page writable. Addresses 64-127 are guaranteed since we filled the whole address space
        for (let i = 1; i < n; i++) {
          await fbf.free(i * BLOCK_SIZE);
        }
        task.fn = async () => {
          await blockFile.commit();
          let sizeBlocks = (await file.stat()).size / 32;
          let quitNext = false;
          for (let i = 0; i < 30; i++) {
            await blockFile.commit();
            const newSize = (await file.stat()).size / 32;
            if (newSize === sizeBlocks) {
              if (quitNext) break;
              quitNext = true;
            }
            sizeBlocks = newSize;
          }
        };
      },
    },
  );
});
