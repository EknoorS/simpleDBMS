// @author Petar Vitorac
// @date 2025-4-1

import { describe, expect, test } from 'vitest';
import { BPlusTree, MockBTree, OptimallyFilledBPlusTree, TwoThreeBTree, type BTreeConfig } from './btree.mjs';
import { BLOCK_SIZE, PageTableFile } from './freeblockfile.mjs';
import type { ByteString } from './bytestring.mjs';
import { MockFile } from './file.mjs';
import assert from 'node:assert';
import { randomBytes } from 'node:crypto';

describe.each([MockBTree, TwoThreeBTree, BPlusTree, OptimallyFilledBPlusTree])('BTree', (Tree) => {
  test('works with default config for number keys', async () => {
    const realFile = new MockFile();
    await realFile.open();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);
    const btree = new Tree(
      new (class implements BTreeConfig<number, string> {
        compareKeys(key1: number, key2: number): number {
          assert(key1 !== undefined && key2 !== undefined);
          return key1 - key2;
        }

        keyToBytes(key: number): ByteString {
          assert(key !== undefined);
          const b = Buffer.allocUnsafe(8);
          b.writeDoubleLE(key);
          return b as ByteString;
        }

        valueToBytes(value: string): ByteString {
          assert(value !== undefined);
          return Buffer.from(value + '\u0000') as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [number, number] {
          assert(startBuffer !== undefined);
          return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          assert(startBuffer !== undefined);
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      file,
      btreeLocation,
    );

    expect(btree.getLocation()).toEqual(btreeLocation);
    expect(await btree.get(5)).toBeUndefined();
    await btree.insert(5, 'five');
    expect(await btree.get(5)).toEqual('five');
    await expect(btree.insert(5, 'different')).rejects.toThrowError();
    await btree.insert(10, 'ten');
    await btree.insert(1, 'one');
    const nextBegin = (await btree.next())!;
    expect(nextBegin.slice(0, 2)).toEqual([1, 'one']);
    const nextA = (await btree.next(1))!;
    expect(nextA.slice(0, 2)).toEqual([5, 'five']);
    const nextWithHintA = await btree.next(1, nextBegin[2]);
    expect(nextA).toEqual(nextWithHintA);
    expect((await btree.next(8))!.slice(0, 2)).toEqual([10, 'ten']);
    expect(await btree.next(10)).toBeUndefined();
    expect((await btree.next(4, undefined, true))!.slice(0, 2)).toEqual([5, 'five']);
    expect((await btree.next(5, undefined, true))!.slice(0, 2)).toEqual([5, 'five']);
    expect((await btree.prev())!.splice(0, 2)).toEqual([10, 'ten']);
    expect((await btree.prev(10))!.splice(0, 2)).toEqual([5, 'five']);
    expect((await btree.prev(6, undefined, true))!.splice(0, 2)).toEqual([5, 'five']);
    expect((await btree.prev(5, undefined, true))!.splice(0, 2)).toEqual([5, 'five']);
    expect(await btree.prev(1)).toBeUndefined();
    await btree.remove(5);
    expect(await btree.get(5)).toBeUndefined();
    await expect(btree.remove(5)).rejects.toThrowError();
    expect(await btree.isEmpty()).toBe(false);
    await btree.remove(10);
    await btree.remove(1);
    expect(await btree.isEmpty()).toBe(true);
    expect(await btree.next()).toBeUndefined();
    expect(await btree.prev()).toBeUndefined();
    await btree.free();
  });

  test('works with default config for string keys', async () => {
    const realFile = new MockFile();
    await realFile.open();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);

    const btree = new Tree(
      new (class implements BTreeConfig<string, string> {
        compareKeys(key1: string, key2: string): number {
          assert(key1 !== undefined && key2 !== undefined);
          return key1.localeCompare(key2);
        }

        keyToBytes(key: string): ByteString {
          assert(key !== undefined);
          return Buffer.from(key + '\u0000') as ByteString;
        }

        valueToBytes(value: string): ByteString {
          assert(value !== undefined);
          return Buffer.from(value + '\u0000') as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [string, number] {
          assert(startBuffer !== undefined);
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          assert(startBuffer !== undefined);
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      file,
      btreeLocation,
    );

    expect(btree.getLocation()).toEqual(btreeLocation);
    expect(await btree.get('bb')).toBeUndefined();
    await btree.insert('bb', 'middle');
    expect(await btree.get('bb')).toEqual('middle');
    await expect(btree.insert('bb', 'different')).rejects.toThrowError();
    await btree.insert('zz', 'big');
    await btree.insert('aa', 'small');
    const nextBegin = (await btree.next())!;
    expect(nextBegin.slice(0, 2)).toEqual(['aa', 'small']);
    const nextA = (await btree.next('aa'))!;
    expect(nextA.slice(0, 2)).toEqual(['bb', 'middle']);
    const nextWithHintA = await btree.next('aa', nextBegin[2]);
    expect(nextA).toEqual(nextWithHintA);
    expect((await btree.next('xx'))!.slice(0, 2)).toEqual(['zz', 'big']);
    expect(await btree.next('zz')).toBeUndefined();
    expect((await btree.next('ba', undefined, true))!.slice(0, 2)).toEqual(['bb', 'middle']);
    expect((await btree.next('bb', undefined, true))!.slice(0, 2)).toEqual(['bb', 'middle']);
    expect((await btree.prev())!.splice(0, 2)).toEqual(['zz', 'big']);
    expect((await btree.prev('zz'))!.splice(0, 2)).toEqual(['bb', 'middle']);
    expect((await btree.prev('bc', undefined, true))!.slice(0, 2)).toEqual(['bb', 'middle']);
    expect((await btree.prev('bb', undefined, true))!.slice(0, 2)).toEqual(['bb', 'middle']);
    expect(await btree.prev('aa')).toBeUndefined();
    await btree.remove('bb');
    expect(await btree.get('bb')).toBeUndefined();
    await expect(btree.remove('bb')).rejects.toThrowError();
    expect(await btree.isEmpty()).toBe(false);
    await btree.remove('zz');
    await btree.remove('aa');
    expect(await btree.isEmpty()).toBe(true);
    expect(await btree.next()).toBeUndefined();
    expect(await btree.prev()).toBeUndefined();
    await btree.free();
  });

  test('works on randomly generated large example', async () => {
    const realFile = new MockFile();
    await realFile.open();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);
    const btree = new Tree(
      new (class implements BTreeConfig<string, string> {
        compareKeys(key1: string, key2: string): number {
          assert(key1 !== undefined && key2 !== undefined);
          return key1.localeCompare(key2);
        }

        keyToBytes(key: string): ByteString {
          assert(key !== undefined);
          return Buffer.from(key + '\u0000') as ByteString;
        }

        valueToBytes(value: string): ByteString {
          assert(value !== undefined);
          return Buffer.from(value + '\u0000') as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [string, number] {
          assert(startBuffer !== undefined);
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          assert(startBuffer !== undefined);
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      file,
      btreeLocation,
    );

    // generate 1000 random keys
    const nKeys = 1000;

    const uniqueKeysSet = new Set<string>();
    while (uniqueKeysSet.size < nKeys) uniqueKeysSet.add(randomBytes(Math.floor(Math.random() * 500)).toString('hex'));
    const uniqueKeys = Array.from(uniqueKeysSet);

    // insert them in btree
    for (const key of uniqueKeys) {
      await btree.insert(key, 'text' + key[0]);
    }

    // iterate over all elements
    const readFromBtree: string[] = [];
    let result = await btree.next();
    while (result) {
      const [k, _, h] = result;
      readFromBtree.push(k);
      result = await btree.next(k, h);
    }

    // expect result to match
    expect(readFromBtree).toEqual(uniqueKeys.sort((a, b) => a.localeCompare(b)));

    // no errors in visualization
    await btree.visualize();

    // iterate in reverse order over all elements
    readFromBtree.splice(0, readFromBtree.length);
    result = await btree.prev();
    while (result) {
      const [k, _, h] = result;
      readFromBtree.push(k);
      result = await btree.prev(k, h);
    }

    // expect result to match
    expect(readFromBtree).toEqual(uniqueKeys.sort((a, b) => b.localeCompare(a)));

    // iterate in reverse order over all elements and jump forward between blocks once
    readFromBtree.splice(0, readFromBtree.length);
    result = await btree.prev();
    let firstHint = -2;
    while (result) {
      const [k, _, h0] = result;
      let h = h0; // eslint yay
      if (firstHint !== -1 && h !== firstHint) {
        if (firstHint === -2) firstHint = h;
        else {
          h = firstHint;
          firstHint = -1;
        }
      }
      readFromBtree.push(k);
      result = await btree.prev(k, h);
    }

    // expect result to match
    expect(readFromBtree).toEqual(uniqueKeys.sort((a, b) => b.localeCompare(a)));

    // test get
    let getCount = 0;
    while (getCount++ < 100) {
      const idx = Math.floor(Math.random() * nKeys);
      expect(await btree.get(uniqueKeys[idx])).toEqual('text' + uniqueKeys[idx][0]);
    }

    // shuffle keys
    for (let i = uniqueKeys.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1)); // Generate a random index
      [uniqueKeys[i], uniqueKeys[j]] = [uniqueKeys[j], uniqueKeys[i]]; // Swap elements
    }

    // remove ~99% of keys
    const remainingUniqueKeys: string[] = [];
    for (const key of uniqueKeys) {
      if (Math.random() > 0.01) {
        await btree.remove(key);
      } else remainingUniqueKeys.push(key);
    }

    // iterate over all elements
    readFromBtree.splice(0, readFromBtree.length);
    result = await btree.next();
    while (result) {
      const [k, _, h] = result;
      readFromBtree.push(k);
      result = await btree.next(k, h);
    }

    // expect result to match
    expect(readFromBtree).toEqual(remainingUniqueKeys.sort((a, b) => a.localeCompare(b)));
  });
});

describe('TwoThreeBTree', () => {
  test('tree structure on a complex example', async () => {
    const realFile = new MockFile();
    await realFile.open();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);
    const btree = new TwoThreeBTree(
      new (class implements BTreeConfig<number, string> {
        compareKeys(key1: number, key2: number): number {
          assert(key1 !== undefined && key2 !== undefined);
          return key1 - key2;
        }

        keyToBytes(key: number): ByteString {
          assert(key !== undefined);
          const b = Buffer.allocUnsafe(8);
          b.writeDoubleLE(key);
          return b as ByteString;
        }

        valueToBytes(value: string): ByteString {
          assert(value !== undefined);
          return Buffer.from(value + '\u0000') as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [number, number] {
          assert(startBuffer !== undefined);
          return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          assert(startBuffer !== undefined);
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      file,
      btreeLocation,
    );

    await btree.insert(5, 'five');
    await btree.insert(50, 'fifty');
    await btree.insert(6, 'six');
    await btree.insert(7, 'seven');
    await btree.insert(10, 'ten');
    await btree.insert(20, 'twenty');
    await btree.insert(2, 'two');
    await btree.insert(3, 'two');
    await btree.insert(8, 'eight');
    await btree.insert(4, 'four');

    const expectedInitial = `
▁▁▁▁▁▁▁▁▁▁
          ▁▁▁▁▁▁▁▁▁▁
                    20,50
          20
                    10
          10
                    7,8
          ▔▔▔▔▔▔▔▔▔▔
7
          ▁▁▁▁▁▁▁▁▁▁
                    6
          6
                    4,5
          ▔▔▔▔▔▔▔▔▔▔
4
          ▁▁▁▁▁▁▁▁▁▁
                    3
          3
                    2
          ▔▔▔▔▔▔▔▔▔▔
▔▔▔▔▔▔▔▔▔▔`;
    expect((await btree.visualize()).trim()).toEqual(expectedInitial.trim());

    await btree.remove(7);
    await btree.remove(10);
    const expected1 = `
▁▁▁▁▁▁▁▁▁▁
          ▁▁▁▁▁▁▁▁▁▁
                    50
          50
                    20
          20
                    8
          ▔▔▔▔▔▔▔▔▔▔
8
          ▁▁▁▁▁▁▁▁▁▁
                    6
          6
                    4,5
          ▔▔▔▔▔▔▔▔▔▔
4
          ▁▁▁▁▁▁▁▁▁▁
                    3
          3
                    2
          ▔▔▔▔▔▔▔▔▔▔
▔▔▔▔▔▔▔▔▔▔`;
    expect((await btree.visualize()).trim()).toEqual(expected1.trim()); // illustrates redistribution

    await btree.remove(6);
    await btree.remove(4);
    const expected2 = `
▁▁▁▁▁▁▁▁▁▁
          ▁▁▁▁▁▁▁▁▁▁
                    50
          50
                    20
          ▔▔▔▔▔▔▔▔▔▔
20
          ▁▁▁▁▁▁▁▁▁▁
                    8
          8
                    5
          ▔▔▔▔▔▔▔▔▔▔
5
          ▁▁▁▁▁▁▁▁▁▁
                    3
          3
                    2
          ▔▔▔▔▔▔▔▔▔▔
▔▔▔▔▔▔▔▔▔▔`;
    expect((await btree.visualize()).trim()).toEqual(expected2.trim()); // illustrates redistribution across internal nodes

    await btree.remove(2);
    const expected3 = `
▁▁▁▁▁▁▁▁▁▁
          ▁▁▁▁▁▁▁▁▁▁
                    50
          50
                    20
          ▔▔▔▔▔▔▔▔▔▔
20
          ▁▁▁▁▁▁▁▁▁▁
                    8
          8
                    5
          5
                    3
          ▔▔▔▔▔▔▔▔▔▔
▔▔▔▔▔▔▔▔▔▔`;
    expect((await btree.visualize()).trim()).toEqual(expected3.trim()); // illustrates merging

    await btree.remove(5);
    await btree.remove(8);
    const expected4 = `
▁▁▁▁▁▁▁▁▁▁
          50
50
          20
20
          3
▔▔▔▔▔▔▔▔▔▔`;
    expect((await btree.visualize()).trim()).toEqual(expected4.trim()); // illustrates root replacement

    await btree.remove(3);
    await btree.remove(20);
    await btree.remove(50);
    expect(await btree.isEmpty()).toBe(true);
    await btree.insert(1000, 'thousand');
    expect(await btree.isEmpty()).toBe(false);
    const expected5 = `
▁▁▁▁▁▁▁▁▁▁
1000
▔▔▔▔▔▔▔▔▔▔`;
    expect((await btree.visualize()).trim()).toEqual(expected5.trim()); // illustrates completely emptying tree
  });
});

describe('OptimallyFilledBPlusTree', () => {
  const testBTConfig: BTreeConfig<number, string> = new (class implements BTreeConfig<number, string> {
    compareKeys(key1: number, key2: number): number {
      assert(key1 !== undefined && key2 !== undefined);
      return key1 - key2;
    }

    keyToBytes(key: number): ByteString {
      assert(key !== undefined);
      const b = Buffer.allocUnsafe(8);
      b.writeDoubleLE(key);
      return b as ByteString;
    }

    valueToBytes(value: string): ByteString {
      assert(value !== undefined);
      return Buffer.from(value + '\u0000') as ByteString;
    }

    bytesToKey(startBuffer: ByteString): [number, number] {
      assert(startBuffer !== undefined);
      return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
    }

    bytesToValue(startBuffer: ByteString): [string, number] {
      assert(startBuffer !== undefined);
      const nullByteIndex = startBuffer.indexOf(0);
      return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
    }
  })();
  test('works for bulk insert', async () => {
    const realFile = new MockFile();
    await realFile.open();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);
    const btree = new OptimallyFilledBPlusTree(testBTConfig, file, btreeLocation);

    const buffer = Buffer.alloc(10 * BLOCK_SIZE);
    for (let i = 0; i < 640; i++) {
      buffer.writeDoubleLE(i, i * 64);
      buffer.write('x'.repeat(55), i * 64 + 8, 'ascii');
    }
    await btree.bulkInsert(buffer);

    // iterate over all elements
    let result = await btree.next();
    for (let i = 0; i < 640; i++) {
      const [k, v, h] = result!;
      expect(k).toEqual(i);
      expect(v).toEqual('x'.repeat(55));
      result = await btree.next(k, h);
    }
    expect(result).toBeUndefined();
  });
  test('bulk insert edge case: if everything fits in 1 node', async () => {
    const realFile = new MockFile();
    await realFile.open();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);
    const btree = new OptimallyFilledBPlusTree(testBTConfig, file, btreeLocation);
    const N = 10;

    const buffer = Buffer.alloc(((10 * BLOCK_SIZE) / 640) * N);
    for (let i = 0; i < N; i++) {
      buffer.writeDoubleLE(i, i * 64);
      buffer.write('x'.repeat(55), i * 64 + 8, 'ascii');
    }
    await btree.bulkInsert(buffer);

    // iterate over all elements
    let result = await btree.next();
    for (let i = 0; i < N; i++) {
      const [k, v, h] = result!;
      expect(k).toEqual(i);
      expect(v).toEqual('x'.repeat(55));
      result = await btree.next(k, h);
    }
    expect(result).toBeUndefined();
  });
  test('bulk insert edge case: more than 2 internal nodes', async () => {
    const realFile = new MockFile();
    await realFile.open();
    const file = await PageTableFile.open(realFile);
    const btreeLocation = await file.alloc(BLOCK_SIZE);
    const btree = new OptimallyFilledBPlusTree(
      new (class implements BTreeConfig<string, number> {
        compareKeys(key1: string, key2: string): number {
          assert(key1 !== undefined && key2 !== undefined);
          return key1.localeCompare(key2);
        }

        keyToBytes(key: string): ByteString {
          assert(key !== undefined);
          return Buffer.from(key + '\u0000') as ByteString;
        }

        valueToBytes(value: number): ByteString {
          assert(value !== undefined);
          const b = Buffer.allocUnsafe(8);
          b.writeDoubleLE(value);
          return b as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [string, number] {
          assert(startBuffer !== undefined);
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }

        bytesToValue(startBuffer: ByteString): [number, number] {
          assert(startBuffer !== undefined);
          return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
        }
      })(),
      file,
      btreeLocation,
    );
    const N = 128;

    const longString = 'x'.repeat(511 - 8 - 8);

    const buffer = Buffer.alloc(512 * N);
    for (let i = 0; i < N; i++) {
      buffer.write(longString, i * 512, 'ascii');
      buffer.write((i + 0x10000000).toString(16), i * 512 + longString.length, 'ascii');
      buffer.writeDoubleLE(i, i * 512 + 512 - 8);
    }
    await btree.bulkInsert(buffer);

    // iterate over all elements
    let result = await btree.next();
    for (let i = 0; i < N; i++) {
      const [k, v, h] = result!;
      expect(v).toEqual(i);
      result = await btree.next(k, h);
    }
    expect(result).toBeUndefined();
  });
});
