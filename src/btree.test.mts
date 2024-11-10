// @author Petar Vitorac
// @date 2024-11-10

import { describe, expect, test } from 'vitest';
import { BTree, type BTreeConfig } from './btree.mjs';
import { MockFile } from './mockfile.mjs';
import type { ByteString } from './freeblockfile.mjs';

describe('BTree', () => {
  test('works with default config for number keys', () => {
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

        bytesToKey(bytes: ByteString): number {
          return bytes.readInt32LE();
        }

        bytesToValue(bytes: ByteString): string {
          return bytes.toString();
        }

        valueSize: number = 100;
        keySize: number = 4;
      })(),
      new MockFile(),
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
    btree.remove(5);
    expect(btree.get(5)).toBeUndefined();
  });

  test('works with default config for string keys', () => {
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

        bytesToKey(bytes: ByteString): string {
          return bytes.toString();
        }

        bytesToValue(bytes: ByteString): string {
          return bytes.toString();
        }

        valueSize: number = 100;
        keySize: number = 100;
      })(),
      new MockFile(),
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
    btree.remove('bb');
    expect(btree.get('bb')).toBeUndefined();
  });
});
