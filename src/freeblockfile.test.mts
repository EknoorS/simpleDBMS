// @author Vladislav Morozov
// @date 2024-11-10

import { describe, expect, test } from 'vitest';
import { InMemoryBlockFileMock } from './freeblockfile.mjs';
import { type ByteString } from './bytestring.mjs';
import { MockFile } from './file.mjs';

describe.each([InMemoryBlockFileMock])('BlockFile', (c) => {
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
    // discard blockFile2
    const blockFile2 = await c.open(mockFile);
    const res2 = await blockFile2.read(a1 + 10, 4);
    await blockFile2.free(a1);
    await blockFile2.commit();
    expect(res2.toString()).toEqual(test);
  });
});
