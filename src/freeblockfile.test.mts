// @author Vladislav Morozov
// @date 2024-11-19

import { describe, expect, test } from 'vitest';
import { InMemoryBlockFileMock, PageTableFile } from './freeblockfile.mjs';
import { MockFile } from './file.mjs';
import type { ByteString } from './bytestring.mjs';

describe.each([InMemoryBlockFileMock, PageTableFile])('BlockFile', (c) => {
  describe(c.name, () => {
    test('block 0 works', async () => {
      const debug = 0;
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile, debug);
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
    test('works', async () => {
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
    test('commit cancelled', async () => {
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
      const blockFile2 = await c.open(mockFile, debug);
      const res2 = await blockFile2.read(a1 + 10, 4);
      expect(res2.toString()).toEqual('\u0000\u0000\u0000\u0000');
      await blockFile2.free(a1);
      await blockFile2.commit();
    });
    test('works for a few repeated things', async () => {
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
    test('works with 2000 blocks', async () => {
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
  });
});

describe('PageTableFile', () => {
  test('can be filled fully and then freed fully', async () => {
    const debug = 0;
    const l15: string[] = [];
    for (let i = 0; i < 15; i++) l15.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 16); // 16 => 2 pages per PT => VA max address = 2^4 = 16
    const a15: number[] = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    await expect(() => blockFile.alloc()).rejects.toThrow(); // The VA space is completely full with 0-block + 15 allocated blocks
    await blockFile.commit();
    for (let i = 0; i < l15.length; i++) {
      const res1 = await blockFile.read(a15[i], l15[i].length);
      expect(res1.toString()).toEqual(l15[i]);
      await blockFile.free(a15[i]);
    }
    await blockFile.commit();
  });
  test('can be filled fully and then freed fully twice without commit', async () => {
    const debug: number = 0;
    const l15: string[] = [];
    for (let i = 0; i < 15; i++) l15.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 16); // 16 => 2 pages per PT => VA max address = 2^4 = 16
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
    await expect(mockFile.stat()).resolves.toEqual({ size: 6 * 16 });
  });
  test('can be filled fully and then freed fully twice', async () => {
    const debug: number = 0;
    const l15: string[] = [];
    for (let i = 0; i < 15; i++) l15.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 16); // 16 => 2 pages per PT => VA max address = 2^4 = 16
    let a15: number[] = [];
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
    a15 = [];
    for (const s of l15) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a15.push(a);
    }
    for (let i = 0; i < l15.length; i++) {
      const res1 = await blockFile.read(a15[i], l15[i].length);
      expect(res1.toString()).toEqual(l15[i]);
      await blockFile.free(a15[i]);
    }
    await blockFile.commit();
  });
});
