// @author: ChatGPT [Rik Robben]
// @date: 2024-11-21

import { describe, it, expect } from 'vitest';
import { CollectionBTreeConfig } from './btreeconfigs.mjs';
import type { VirtualAddress } from './freeblockfile.mjs';

describe('CollectionBTreeConfig', () => {
  const btreeConfig = new CollectionBTreeConfig();

  describe('compareKeys', () => {
    it('should compare keys in reverse lexicographical order', () => {
      expect(btreeConfig.compareKeys('b', 'a')).toBeGreaterThan(0);
      expect(btreeConfig.compareKeys('a', 'b')).toBeLessThan(0);
      expect(btreeConfig.compareKeys('a', 'a')).toBe(0);
    });
  });

  describe('keyToBytes and bytesToKey', () => {
    it('should serialize and deserialize a key correctly', () => {
      const key = 'exampleKey';
      const bytes = btreeConfig.keyToBytes(key);
      const [deserializedKey, length] = btreeConfig.bytesToKey(bytes);

      expect(Buffer.isBuffer(bytes)).toBe(true);
      expect(deserializedKey).toEqual(key);
      expect(length).toBe(key.length + 1); // +1 for the null byte
    });
  });

  describe('valueToBytes and bytesToValue', () => {
    it('should serialize and deserialize a value (NodePointer) correctly', () => {
      // Mock NodePointer as a number
      const value: VirtualAddress = 12345;
      const bytes = btreeConfig.valueToBytes(value);
      const [deserializedValue, length] = btreeConfig.bytesToValue(bytes);

      expect(Buffer.isBuffer(bytes)).toBe(true);
      expect(deserializedValue).toBe(value);
      expect(length).toBe(8); // NodePointer is 8 bytes
    });
  });
});
