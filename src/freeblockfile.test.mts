// @author Vladislav Morozov
// @date 2024-11-18

import { describe, expect, test } from 'vitest';
import { InMemoryBlockFileMock, PageTableFile } from './freeblockfile.mjs';
import { MockFile } from './file.mjs';
import type { ByteString } from './bytestring.mjs';

describe.each([InMemoryBlockFileMock, PageTableFile])('BlockFile', (c) => {
  describe(c.name, () => {
    test('block 0 works', async () => {
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile);
      const test = 'test';
      await blockFile.write(0, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(0, 4);
      expect(res1.toString()).toEqual(test);
      await blockFile.commit();
      // discard blockFile
      const blockFile2 = await c.open(mockFile);
      const res2 = await blockFile2.read(0, 4);
      expect(res2.toString()).toEqual(test);
    });
    test('works', async () => {
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile);
      const a1 = await blockFile.alloc(50);
      const test = 'test';
      await blockFile.write(a1 + 10, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(a1 + 10, 4);
      expect(res1.toString()).toEqual(test);
      await blockFile.commit();
      // discard blockFile
      const blockFile2 = await c.open(mockFile);
      const res2 = await blockFile2.read(a1 + 10, 4);
      expect(res2.toString()).toEqual(test);
      await blockFile2.free(a1);
      await blockFile2.commit();
    });
    test('commit cancelled', async () => {
      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await c.open(mockFile);
      const a1 = await blockFile.alloc(50);
      await blockFile.commit();
      const test = 'test';
      await blockFile.write(a1 + 10, Buffer.from(test) as ByteString);
      const res1 = await blockFile.read(a1 + 10, 4);
      expect(res1.toString()).toEqual(test);
      // discard blockFile
      const blockFile2 = await c.open(mockFile);
      const res2 = await blockFile2.read(a1 + 10, 4);
      expect(res2.toString()).toEqual('\u0000\u0000\u0000\u0000');
      await blockFile2.free(a1);
      await blockFile2.commit();
    });
  });
});
