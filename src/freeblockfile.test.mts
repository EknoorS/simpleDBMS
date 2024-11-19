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
    const debug = -1;
    const l16: string[] = [];
    for (let i = 0; i < 15; i++) l16.push(`${i}`);
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile, debug, 16);
    const a16: number[] = [];
    for (const s of l16) {
      const a = await blockFile.alloc(8);
      await blockFile.write(a, Buffer.from(s) as ByteString);
      a16.push(a);
    }
    await blockFile.commit();
    for (let i = 0; i < l16.length; i++) {
      const res1 = await blockFile.read(a16[i], l16[i].length);
      expect(res1.toString()).toEqual(l16[i]);
      await blockFile.free(a16[i]);
    }
    await blockFile.commit();
  });
});
