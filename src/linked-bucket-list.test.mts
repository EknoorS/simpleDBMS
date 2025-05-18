// @author Vladislav Morozov
// @date 2025-02-21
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
    const lbl = LinkedBucketList.create(fbf, 0, 8, 1);
    const buf = lbl.toBytes();
    await lbl.save();
    const lbl2 = await LinkedBucketList.fromBytes(fbf, 0);
    const buf2 = lbl2.toBytes();
    expect(buf2).toEqual(buf);
  });
  test('works', async () => {
    const fbf = await makeFbf();
    const lbl = LinkedBucketList.create(fbf, 0, 8, 1);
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
      c++;
    }
    await lbl.remove(al.pop()!);
    for (const a of al) await lbl.remove(a);
  });
  test('clears', async () => {
    const fbf = await makeFbf();
    const lbl = LinkedBucketList.create(fbf, 0, 8, 1);
    const al: [number, number][] = [];
    for (let i = 1; i < 100; i += 10) {
      const buf = Buffer.allocUnsafe(8);
      buf.writeDoubleLE(i);
      const a = await lbl.insert(buf);
      al.push(a);
    }
    await lbl.clear();
    await fbf.commit();
  });
  test('works with multiple epb', async () => {
    const fbf = await makeFbf();
    const lbl = LinkedBucketList.create(fbf, 0, 8, 3);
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
      c++;
    }
    await lbl.remove(al.pop()!);
    for (const a of al) await lbl.remove(a);
  });
  test('works with a sequence of operations', async () => {
    const fbf = await makeFbf();
    let lbl = LinkedBucketList.create(fbf, 0, 8, 3);
    const l: [[number, number], number][] = [];
    let c = 1;
    // 0 add, number remove @, -1 reload list
    for (const op of [0, 0, 0, 0, 0, 0, 0, -1, 0, 0, 0, 9, -1, 3, 4, 4, -1, 3, 0, 0, 0, 6, -1, 0, 6, 6, 1, 1, 2, 1]) {
      if (op === 0) {
        const buf = Buffer.allocUnsafe(8);
        buf.writeDoubleLE(c);
        const a = await lbl.insert(buf);
        l.push([a, c]);
        c++;
      } else if (op === -1) {
        await lbl.save();
        lbl = await LinkedBucketList.fromBytes(fbf, 0);
      } else {
        expect(op).toBeLessThanOrEqual(l.length);
        const [a, n] = l[op - 1];
        const buf = await fbf.read(a[0], 8);
        expect(buf.readDoubleLE()).toEqual(n);
        await lbl.remove(a);
        l.splice(op - 1, 1);
      }
      //await lbl.printDiagram();
    }
    for (const a of l) await lbl.remove(a[0]);
  });
  test('iteration works with multiple epb', async () => {
    const fbf = await makeFbf();
    const lbl = LinkedBucketList.create(fbf, 0, 8, 3);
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
      c++;
    }
    await lbl.remove(al.splice(1, 1)[0]);
    const l2: number[] = [];
    for await (const el of lbl) l2.push(el[0]);
    expect(l2.toSorted((a, b) => a - b)).toEqual(al.map((e) => e[0]).toSorted((a, b) => a - b));
    for (const a of al) await lbl.remove(a);
  });
  test('error', async () => {
    const fbf = await makeFbf();
    await expect(async () => await LinkedBucketList.fromBytes(fbf, undefined)).rejects.toThrow();
  });
});
