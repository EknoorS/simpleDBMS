// @author Vladislav Morozov
// @date 2024-12-7

import { describe, expect, test } from 'vitest';
import { BLOCK_SIZE, InMemoryBlockFileMock, PageTableFile } from './freeblockfile.mjs';
import { MockFile } from './file.mjs';
import type { ByteString } from './bytestring.mjs';

describe.each([InMemoryBlockFileMock, PageTableFile])('BlockFile', (c) => {
  describe(c.name, () => {
    // Read Write Commit Alloc Free
    test('block 0 rwc', async () => {
      const debug = 0;
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile, debug);
      await expect(blockFile.read(0)).resolves.toEqual(Buffer.alloc(BLOCK_SIZE));
      const test = 'test';
      await blockFile.write(0, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(0, 4);
      expect(res1.toString()).toEqual(test);
      await blockFile.commit();
      // discard blockFile
      const blockFile2 = await c.open(mockFile, debug);
      const res2 = await blockFile2.read(0, 4);
      expect(res2.toString()).toEqual(test);
    });
    test('basic operations work (rwcaf)', async () => {
      const debug = 0;
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile, debug);
      const a1 = await blockFile.alloc(50);
      const test = 'test';
      await blockFile.write(a1 + 10, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(a1 + 10, 4);
      expect(res1.toString()).toEqual(test);
      await blockFile.commit();
      // discard blockFile
      const blockFile2 = await c.open(mockFile, debug);
      const res2 = await blockFile2.read(a1 + 10, 4);
      expect(res2.toString()).toEqual(test);
      await blockFile2.free(a1);
      await blockFile2.commit();
    });
    test('commit can be cancelled (rwac)', async () => {
      const debug = 0;
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile, debug);
      const a1 = await blockFile.alloc(50);
      await blockFile.commit();
      const test = 'test';
      await blockFile.write(a1 + 10, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(a1 + 10, 4);
      expect(res1.toString()).toEqual(test);
      // discard blockFile
      const blockFile2 = await c.open(mockFile, debug, BLOCK_SIZE, 65536, true);
      const res2 = await blockFile2.read(a1 + 10, 4);
      expect(res2.toString()).toEqual('\u0000\u0000\u0000\u0000');
      await blockFile2.free(a1);
      await blockFile2.commit();
    });
    test('works for repeated awrf / awcrf', async () => {
      const debug = 0;
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile, debug);
      const a1 = await blockFile.alloc(50);
      const test = 'test';
      await blockFile.write(a1 + 10, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(a1 + 10, 4);
      expect(res1.toString()).toEqual(test);
      await blockFile.commit();
      // discard blockFile
      const blockFile2 = await c.open(mockFile, debug);
      const res2 = await blockFile2.read(a1 + 10, 4);
      expect(res2.toString()).toEqual(test);
      await blockFile2.free(a1);
      const a2 = await blockFile2.alloc(50);
      const res3 = await blockFile2.read(a2 + 10, 4);
      expect(res3.toString()).toEqual('\u0000\u0000\u0000\u0000');
      await blockFile2.write(a2 + 10, Buffer.from(test) as ByteString);
      const res4 = await blockFile2.read(a2 + 10, 4);
      expect(res4.toString()).toEqual(test);
      await blockFile2.free(a2);
      const a3 = await blockFile2.alloc(50);
      const res5 = await blockFile2.read(a3 + 10, 4);
      expect(res5.toString()).toEqual('\u0000\u0000\u0000\u0000');
      await blockFile2.write(a3 + 10, Buffer.from(test) as ByteString);
      const res6 = await blockFile2.read(a3 + 10, 4);
      expect(res6.toString()).toEqual(test);
      await blockFile2.commit();
    });
    test('works with 2000 blocks (awrf, c)', async () => {
      const debug = 0;
      const l2000: string[] = [];
      for (let i = 0; i < 2000; i++) l2000.push(`${i}`);
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile, debug);
      const a2000: number[] = [];
      for (const s of l2000) {
        const a = await blockFile.alloc(50);
        await blockFile.write(a + 10, Buffer.from(s) as ByteString);
        a2000.push(a);
      }
      for (let i = 0; i < l2000.length; i++) {
        const res1 = await blockFile.read(a2000[i] + 10, l2000[i].length);
        expect(res1.toString()).toEqual(l2000[i]);
        await blockFile.free(a2000[i]);
      }
      await blockFile.commit();
    });
    test('errors', async () => {
      const debug = 0;
      const mockFile = new MockFile();
      await mockFile.open();
      let blockFile = await c.open(mockFile, debug);
      await expect(() => blockFile.read(BLOCK_SIZE)).rejects.toThrow(); // outside file
      blockFile = await c.open(mockFile, debug, undefined, undefined, true); // Broken after error
      await expect(() => blockFile.read(1)).rejects.toThrow(); // offset
      blockFile = await c.open(mockFile, debug, undefined, undefined, true);
      await expect(() => blockFile.free(0)).rejects.toThrow(); // 0-block
      blockFile = await c.open(mockFile, debug, undefined, undefined, true);
      let a1 = await blockFile.alloc(50);
      await expect(() => blockFile.free(a1 + 1)).rejects.toThrow(); // offset
      blockFile = await c.open(mockFile, debug, undefined, undefined, true);
      a1 = await blockFile.alloc(50);
      const test = 'test';
      await blockFile.write(a1 + 10, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(a1 + 10, 4);
      expect(res1.toString()).toEqual(test);
      await blockFile.commit();
      // discard blockFile
      let blockFile2 = await c.open(mockFile, debug);
      const res2 = await blockFile2.read(a1 + 10, 4);
      expect(res2.toString()).toEqual(test);
      await blockFile2.free(a1);
      // after free
      await expect(() => blockFile2.read(a1)).rejects.toThrow();
      blockFile2 = await c.open(mockFile, debug, undefined, undefined, true); // Reopen because broken after error
      await blockFile2.free(a1);
      await expect(() => blockFile2.write(a1, Buffer.alloc(1))).rejects.toThrow();
      blockFile2 = await c.open(mockFile, debug, undefined, undefined, true); // Reopen because broken after error
      await blockFile2.free(a1);
      await expect(() => blockFile2.free(a1)).rejects.toThrow();
    });
    test('unimplemented as of current implementation', async () => {
      // Operations on multiple blocks / across block boudaries are not allowed
      const mockFile = new MockFile();
      await mockFile.open();
      let blockFile = await c.open(mockFile, undefined, undefined, undefined, true);
      expect(await blockFile.alloc()).toBe(BLOCK_SIZE);
      await expect(() => blockFile.read(0, BLOCK_SIZE + 1)).rejects.toThrow();
      blockFile = await c.open(mockFile, undefined, undefined, undefined, true);
      expect(await blockFile.alloc()).toBe(BLOCK_SIZE);
      await expect(() => blockFile.read(BLOCK_SIZE - 1, 2)).rejects.toThrow();
      blockFile = await c.open(mockFile, undefined, undefined, undefined, true);
      expect(await blockFile.alloc()).toBe(BLOCK_SIZE);
      await expect(() => blockFile.write(0, Buffer.alloc(BLOCK_SIZE + 1))).rejects.toThrow();
      blockFile = await c.open(mockFile, undefined, undefined, undefined, true);
      expect(await blockFile.alloc()).toBe(BLOCK_SIZE);
      await expect(() => blockFile.write(BLOCK_SIZE - 1, Buffer.alloc(2))).rejects.toThrow();
      blockFile = await c.open(mockFile, undefined, undefined, undefined, true);
      expect(await blockFile.alloc()).toBe(BLOCK_SIZE);
      expect(await blockFile.alloc()).toBe(2 * BLOCK_SIZE);
      await expect(() => blockFile.free(BLOCK_SIZE, BLOCK_SIZE + 1)).rejects.toThrow();
    });
  });
});

describe('PageTableFile', () => {
  test('can be filled fully and then freed fully (no commit)', async () => {
    const debug = 0;
    const l15: string[] = [];
    for (let i = 0; i < 255; i++) l15.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 32); // 32 => 4 pages per PT => VA space = 4^4 = 256 blocks
    const a15: number[] = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    // The VA space is completely full with 0-block + 255 allocated blocks
    let promises: Promise<void>[] = [];
    for (let i = 0; i < l15.length; i++) {
      const p1 = blockFile.read(a15[i], l15[i].length);
      promises.push(expect((async () => (await p1).toString())()).resolves.toEqual(l15[i]));
    }
    await Promise.all(promises);
    promises = [];
    for (let i = 0; i < l15.length; i++) {
      promises.push(blockFile.free(a15[i]));
    }
    await Promise.all(promises);
    await blockFile.commit();
    await expect(mockFile.stat()).resolves.toEqual({ size: 8 * 32 });
  });
  test('can be filled fully and then freed fully twice without commit', async () => {
    const debug: number = 0;
    const l15: string[] = [];
    for (let i = 0; i < 255; i++) l15.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 32);
    let a15: number[] = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    if (debug === -1) await blockFile.printDiagram('After write 1');
    for (let i = 0; i < l15.length; i++) {
      const res1 = await blockFile.read(a15[i], l15[i].length);
      expect(res1.toString()).toEqual(l15[i]);
      await blockFile.free(a15[i]);
    }
    await blockFile.flush();
    if (debug === -1) await blockFile.printDiagram('After free 1');
    a15 = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    if (debug === -1) await blockFile.printDiagram('After write 2');
    for (let i = 0; i < l15.length; i++) {
      const res1 = await blockFile.read(a15[i], l15[i].length);
      expect(res1.toString()).toEqual(l15[i]);
      await blockFile.free(a15[i]);
    }

    await blockFile.commit();
    await expect(mockFile.stat()).resolves.toEqual({ size: 8 * 32 });
  });
  test('can be filled fully and then freed fully twice with commits without cache', async () => {
    const debug: number = 0;
    const l15: string[] = [];
    for (let i = 0; i < 255; i++) l15.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    let blockFile = await PageTableFile.open(mockFile, debug, 32, 0);
    let a15: number[] = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    await blockFile.commit();
    await expect(blockFile.alloc(8)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, debug, 32, 0);
    for (let i = 0; i < l15.length; i++) {
      const res1 = await blockFile.read(a15[i], l15[i].length);
      expect(res1.toString()).toEqual(l15[i]);
      await blockFile.free(a15[i]);
    }
    await blockFile.commit();
    blockFile = await PageTableFile.open(mockFile, debug, 32, 0);
    a15 = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    await blockFile.commit();
    for (let i = 0; i < l15.length; i++) {
      const res1 = await blockFile.read(a15[i], l15[i].length);
      expect(res1.toString()).toEqual(l15[i]);
      await blockFile.free(a15[i]);
    }
    await blockFile.commit();
    await blockFile.commit();
    await expect(mockFile.stat()).resolves.toEqual({ size: 8 * 32 }); // Space efficient after second commit
  });
  test('Multiblock allocation', async () => {
    const debug: number = 0;
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 32);
    const N = 5;
    const a0 = await blockFile.alloc(32 * 5, false);
    const l: string[] = [];
    for (let i = 0; i < N; i++) {
      l.push(`${i}`);
      await blockFile.write(a0 + i * 32, Buffer.from(l[i]) as ByteString);
    }
    await blockFile.commit();
    for (let i = 0; i < N; i++) {
      const res1 = await blockFile.read(a0 + i * 32, l[i].length);
      expect(res1.toString()).toEqual(l[i]);
      await blockFile.free(a0 + i * 32);
    }
    await blockFile.commit();
  });
  test('Multiblock allocation, stressed', async () => {
    const debug: number = -1;
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 32);
    const N = 5;
    await blockFile.alloc(undefined, false, 32 * 5);
    await blockFile.alloc(undefined, false, 32 * 10);

    const a0 = await blockFile.alloc(32 * 5, false);
    const l: string[] = [];
    for (let i = 0; i < N; i++) {
      l.push(`${i}`);
      await blockFile.write(a0 + i * 32, Buffer.from(l[i]) as ByteString);
    }
    await blockFile.commit();
    for (let i = 0; i < N; i++) {
      const res1 = await blockFile.read(a0 + i * 32, l[i].length);
      expect(res1.toString()).toEqual(l[i]);
      await blockFile.free(a0 + i * 32);
    }
    await blockFile.commit();
  });
  test('space efficiency nightmare scenario', async () => {
    // 1. Filled, commited => first 455 blocks not writable
    // 2. Shuffle the blocks in the file randomly with write (making writable places them at the end)
    // 3. Freed random blocks, commited => random holes
    // 4. Now the holes have to be filled (except 5)
    const debug: number = 0;
    const l15: string[] = [];
    for (let i = 0; i < 255; i++) l15.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 32); // VA space = 256 blocks
    const a15: number[] = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    await blockFile.commit();
    // Shuffle addresses (Fisher–Yates algorithm)
    // https://en.wikipedia.org/wiki/Fisher%E2%80%93Yates_shuffle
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
    for (const a of a15Shuffled) await blockFile.write(a, Buffer.alloc(32) as ByteString);
    await blockFile.commit();
    await blockFile.commit();
    await expect(mockFile.stat()).resolves.toEqual({ size: 456 * 32 });
    // Free to create holes and make only 1 page writable. Addresses 64-127 are guaranteed since we filled the whole address space
    for (let i = 64; i < 128; i++) {
      await blockFile.free(i * 32);
    }
    await blockFile.commit();
    let sizeBlocks = (await mockFile.stat()).size / 32;
    let quitNext = false;
    for (let i = 0; i < 30; i++) {
      await blockFile.commit();
      const newSize = (await mockFile.stat()).size / 32;
      expect(newSize).toBeLessThanOrEqual(sizeBlocks);
      if (newSize === sizeBlocks) {
        if (quitNext) break;
        quitNext = true;
      }
      sizeBlocks = newSize;
    }
    // In this scenario, a block of free blocks list can only hold 3 entries,
    // which makes this process very slow bc one move causes up to 4 blocks to become readonly.
    // So to trim 1 block, at worst 1 + 4 + 2 = 7 free writable blocks are needed.
    // To store info about these 7 blocks, another 3 blocks are required at previous commit.
    // Since those 3 blocks will be freed, an additional block is required -> 8 free blocks at worst to be able to trim one block.
    // => 8+3-1 = 10 blocks will sometimes be stuck free.
    // Note that in a real context, the free list block holds 511 entries,
    // so the process converges very quickly and only leaves 1+4+1-1 = 5 blocks stuck free.
    await expect((async () => ((await mockFile.stat()).size / 4) * 3)()).resolves.toBeLessThanOrEqual(
      (1 + 256 - 64 + (1 + 3 + 3 * (4 + 16)) + 10) * 32, // 0-block + user blocks + page tables + 10 allowed free slots
    ); // Space efficient after second commit
  });
  test('root moves in after commit', async () => {
    const debug: number = 0;
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 32);
    for (let i = 1; i < 5; i++) await blockFile.alloc(undefined, false, i * 32);
    await blockFile.alloc(undefined, false, 64 * 32);
    for (let i = 1; i < 5; i++) await blockFile.free(i * 32);
    await blockFile.commit();
    await blockFile.free(64 * 32);
    await blockFile.commit(); // root moves out
    await blockFile.commit(); // root moves back in
    await expect(mockFile.stat()).resolves.toEqual({ size: 8 * 32 });
  });
  test('errors on open', async () => {
    const mockFile = new MockFile();
    await mockFile.open();
    await expect(() => PageTableFile.open(mockFile, 0, 90, 0)).rejects.toThrow();
    await mockFile.truncate(50);
    await expect(() => PageTableFile.open(mockFile, 0, 32, 0)).rejects.toThrow();
    await mockFile.truncate(32);
    const blockFile = await PageTableFile.open(mockFile, 0, 32, 0, true); // ok
    const buf1 = Buffer.alloc(8);
    buf1.writeDoubleLE(1);
    await mockFile.write(buf1, 0);
    await expect(() => PageTableFile.open(mockFile, 0, 32, 0, true)).rejects.toThrow();

    await blockFile.commit();
    await mockFile.truncate(32);
    await expect(() => PageTableFile.open(mockFile, 0, 32, 0)).rejects.toThrow(); // data lost
  });
  test('errors on read, write, free, alloc invalid address', async () => {
    const mockFile = new MockFile();
    await mockFile.open();
    let blockFile = await PageTableFile.open(mockFile, 0, 32);
    await blockFile.commit();
    await expect(() => blockFile.read(1)).rejects.toThrow(); // offset
    blockFile = await PageTableFile.open(mockFile, 0, 32);
    await expect(() => blockFile.read((0 * 64 + 0 * 16 + 0 * 4 + 1) * 32)).rejects.toThrow(); // wrong address
    blockFile = await PageTableFile.open(mockFile, 0, 32);
    await expect(() => blockFile.read((0 * 64 + 0 * 16 + 1 * 4 + 0) * 32)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32);
    await expect(() => blockFile.read((0 * 64 + 1 * 16 + 0 * 4 + 0) * 32)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32);
    await expect(() => blockFile.read((1 * 64 + 0 * 16 + 0 * 4 + 0) * 32)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32);
    await expect(() => blockFile.free(0)).rejects.toThrow(); // zero block
    blockFile = await PageTableFile.open(mockFile, 0, 32);
    await expect(() => blockFile.free((0 * 64 + 0 * 16 + 0 * 4 + 1) * 32)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await expect(() => blockFile.free((0 * 64 + 0 * 16 + 1 * 4 + 0) * 32)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await expect(() => blockFile.free((0 * 64 + 1 * 16 + 0 * 4 + 0) * 32)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await expect(() => blockFile.free((1 * 64 + 0 * 16 + 0 * 4 + 0) * 32)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    const buf = Buffer.alloc(1);
    await expect(() => blockFile.write((0 * 64 + 0 * 16 + 0 * 4 + 1) * 32, buf)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await expect(() => blockFile.write((0 * 64 + 0 * 16 + 1 * 4 + 0) * 32, buf)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await expect(() => blockFile.write((0 * 64 + 1 * 16 + 0 * 4 + 0) * 32, buf)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await expect(() => blockFile.write((1 * 64 + 0 * 16 + 0 * 4 + 0) * 32, buf)).rejects.toThrow();
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await expect(() => blockFile.alloc(1, false, 33)).rejects.toThrow(); // misaligned
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await blockFile.alloc(undefined, undefined, 32);
    await expect(() => blockFile.free(33)).rejects.toThrow(); // misaligned
    blockFile = await PageTableFile.open(mockFile, 0, 32, undefined, true);
    await blockFile.alloc(undefined, undefined, 32);
    await expect(() => blockFile.alloc(undefined, undefined, 32)).rejects.toThrow(); // already in use
  });
});
