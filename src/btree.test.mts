// @author Petar Vitorac
// @date 2024-11-18

import { describe, expect, test } from 'vitest';
import { BTree, type BTreeConfig } from './btree.mjs';
import { MockFile } from './file.mjs';
import type { ByteString } from './bytestring.mjs';
import { InMemoryBlockFileMock } from './freeblockfile.mjs';

describe('BTree', () => {
  test('works with default config for number keys', async () => {
    const btree = new BTree(
      new (class implements BTreeConfig<number, string> {
        compareKeys(key1: number, key2: number): number {
          return key1 - key2;
        }

        keyToBytes(key: number): ByteString {
          const b = Buffer.allocUnsafe(4);
          b.writeInt32LE(key);
          return b as ByteString;
        }

        valueToBytes(value: string): ByteString {
          return Buffer.from(value) as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [number, number] {
          return [startBuffer.subarray(0, 4).readInt32LE(), 4];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      await InMemoryBlockFileMock.open(new MockFile()),
    );
    expect(btree.get(5)).toBeUndefined();
    btree.insert(5, 'five');
    expect(btree.get(5)).toEqual('five');
    expect(() => btree.insert(5, 'different')).toThrowError();
    btree.insert(10, 'ten');
    btree.insert(1, 'one');
    expect(btree.next()).toEqual([1, 'one']);
    expect(btree.next(1)).toEqual([5, 'five']);
    expect(btree.next(7)).toEqual([10, 'ten']);
    expect(btree.next(10)).toBeUndefined();
    expect(btree.prev()).toEqual([10, 'ten']);
    expect(btree.prev(10)).toEqual([5, 'five']);
    expect(btree.prev(1)).toBeUndefined();
    btree.remove(5);
    expect(btree.get(5)).toBeUndefined();
  });

  test('works with default config for string keys', async () => {
    const btree = new BTree(
      new (class implements BTreeConfig<string, string> {
        compareKeys(key1: string, key2: string): number {
          return key1.localeCompare(key2);
        }

        keyToBytes(key: string): ByteString {
          return Buffer.from(key) as ByteString;
        }

        valueToBytes(value: string): ByteString {
          return Buffer.from(value) as ByteString;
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
      await InMemoryBlockFileMock.open(new MockFile()),
    );
    expect(btree.get('bb')).toBeUndefined();
    btree.insert('bb', 'middle');
    expect(btree.get('bb')).toEqual('middle');
    expect(() => btree.insert('bb', 'different')).toThrowError();
    btree.insert('zz', 'big');
    btree.insert('aa', 'small');
    expect(btree.next()).toEqual(['aa', 'small']);
    expect(btree.next('aa')).toEqual(['bb', 'middle']);
    expect(btree.next('xx')).toEqual(['zz', 'big']);
    expect(btree.next('zz')).toBeUndefined();
    expect(btree.prev()).toEqual(['zz', 'big']);
    expect(btree.prev('zz')).toEqual(['bb', 'middle']);
    expect(btree.prev('aa')).toBeUndefined();
    btree.remove('bb');
    expect(btree.get('bb')).toBeUndefined();
  });
});
