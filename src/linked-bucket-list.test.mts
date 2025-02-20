import { describe, expect, test } from 'vitest';
import { MockFile } from './file.mjs';
import { PageTableFile } from './freeblockfile.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';

async function makeFbf(fbfDebug: number = 0) {
  const mockFile = new MockFile();
  await mockFile.open();
  const blockFile = await PageTableFile.open(mockFile, fbfDebug);
  return blockFile;
}

describe('LinkedBucketList', () => {
  test('create and save', async () => {
    const fbf = await makeFbf();
    const lbl = LinkedBucketList.create(fbf, 0, 8);
    const buf = lbl.toBytes();
    await lbl.save();
    const lbl2 = await LinkedBucketList.fromBytes(fbf, 0);
    const buf2 = lbl2.toBytes();
    expect(buf2).toEqual(buf);
  });
  test('works', async () => {
    const fbf = await makeFbf();
    const lbl = LinkedBucketList.create(fbf, 0, 8);
    const al: [number, number][] = [];
    for (let i = 1; i < 100; i += 10) {
      const buf = Buffer.allocUnsafe(8);
      buf.writeDoubleLE(i);
      const a = await lbl.insert(buf);
      al.push(a);
    }
    let c = 0;
    for (let i = 1; i < 100; i += 10) {
      const a = al[c];
      const buf = await fbf.read(a[0], 8);
      expect(buf.readDoubleLE()).toEqual(i);
      await lbl.remove(a);
      c++;
    }
  });
});
