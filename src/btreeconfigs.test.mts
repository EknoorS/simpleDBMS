// @author: ChatGPT [Rik Robben], Ward Van Nuffelen, Ilias Deschuyter
// @date: 2024-11-28

import { describe, it, expect } from 'vitest';
import { DocumentBTreeConfig, FieldBTreeConfig, StringVAConfig } from './btreeconfigs.mjs';
import type { VirtualAddress } from './freeblockfile.mjs';
import { VIRTUAL_ADDRESS_LENGTH } from './simpledbms.mjs';

describe('FieldBTreeConfig', () => {
  const btreeConfig = new FieldBTreeConfig();
  const key1 = { value: '10', id: 0 };
  const key2 = { value: '10', id: 1 };
  const key3 = { value: 10, id: 0 };
  it('should compare keys in reverse lexicographical order', () => {
    expect(btreeConfig.compareKeys(key1, key2)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key1, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key2, key3)).toBeGreaterThan(0);
  });

  it('should serialize and deserialize a key correctly', () => {
    const bytes = btreeConfig.keyToBytes(key1) as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    const [deserializedKey, length] = btreeConfig.bytesToKey(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedKey).toStrictEqual(key1);
    expect(length).toBe(
      1 /** type byte */ +
        key1.value.length +
        1 /** zero termination byte */ +
        1 /** type byte */ +
        8 /** length of number */,
    );
    const bufferUnvalidType = Buffer.from([0x03]);
    const bufferValidType = Buffer.from([0x00]);
    const bufferText = Buffer.from('text');
    const bytesWithUnvalidType = Buffer.concat([bufferUnvalidType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithUnvalidType)).toThrow();

    const bytesWithUnvalidIdType = Buffer.concat([bufferValidType, bufferText, bufferUnvalidType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithUnvalidIdType)).toThrow();
  });

  it('should serialize and deserialize a value (NodePointer) correctly (to 0)', () => {
    const value: VirtualAddress = 12345678;
    const bytes = btreeConfig.valueToBytes(value) as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    expect(bytes.length).toBe(8);
    const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedValue).toBe(0);
    expect(length).toBe(8);
  });
});

describe('StringVAConfig', () => {
  const btreeConfig = new StringVAConfig();
  it('should compare keys in reverse lexicographical order', () => {
    expect(btreeConfig.compareKeys('b', 'a')).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys('a', 'b')).toBeLessThan(0);
    expect(btreeConfig.compareKeys('a', 'a')).toBe(0);
  });
  it('should serialize and deserialize a key correctly', () => {
    const key = 'exampleKey';
    const bytes = btreeConfig.keyToBytes(key);
    const [deserializedKey, length] = btreeConfig.bytesToKey(bytes);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedKey).toBe(key);
    expect(length).toBe(key.length + 1); // +1 for the null byte
  });
  it('should serialize and deserialize a value (NodePointer) correctly', () => {
    // Mock NodePointer as a number
    const value: VirtualAddress = 12345678;
    const bytes = btreeConfig.valueToBytes(value) as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedValue).toBe(value);
    expect(length).toBe(8); // NodePointer is 8 bytes
  });
});

describe('DocumentBTreeConfig', () => {
  const btreeConfig = new DocumentBTreeConfig();
  const key1 = '1';
  const key2 = 1;
  const key3 = true;
  it('should compare keys in reverse lexicographical order', () => {
    expect(btreeConfig.compareKeys('b', 'a')).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys('a', 'b')).toBeLessThan(0);
    expect(btreeConfig.compareKeys('a', 'a')).toBe(0);
    expect(btreeConfig.compareKeys(key1, key2)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key1, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key2, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key2, key2)).toBe(0);
    expect(btreeConfig.compareKeys(key3, key3)).toBe(0);
  });
  it('should serialize and deserialize a key correctly', () => {
    const bytes = btreeConfig.keyToBytes(key1);
    const [deserializedKey, length] = btreeConfig.bytesToKey(bytes);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedKey).toBe(key1);
    expect(length).toBe(1 /** type byte */ + key1.length + 1 /** zero terminating byte */);

    const bufferUnvalidType = Buffer.from([0x03]);
    const bufferText = Buffer.from('text');
    const bytesWithUnvalidType = Buffer.concat([bufferUnvalidType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithUnvalidType)).toThrow();
  });
  it('should serialize and deserialize a value (NodePointer) correctly', () => {
    const value: VirtualAddress = 12345678;
    const bytes = btreeConfig.valueToBytes(value) as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedValue).toBe(value);
    expect(length).toBe(VIRTUAL_ADDRESS_LENGTH);
  });
});
