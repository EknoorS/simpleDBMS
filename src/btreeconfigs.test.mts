// @author: ChatGPT [Rik Robben], Ward Van Nuffelen, Ilias Deschuyter, Mats Vanhamel
// @date: 2025-03-02

import { describe, it, expect } from 'vitest';
import {
  DocumentBTreeConfig,
  FieldBTreeConfig,
  StringVAConfig,
  StringDoubleVALBLConfig,
  LogBTreeConfig,
} from './btreeconfigs.mjs';
import {
  FLAGS_BYTES,
  VIRTUAL_ADDRESS_LENGTH,
  type CollectionPermissionSchema,
  type VirtualAddressAndLength,
  type DoubleVirtualAddressLBL,
} from './simpledbms.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';
import { BLOCK_SIZE, type VirtualAddress } from './freeblockfile.mjs';

describe('FieldBTreeConfig', () => {
  const btreeConfig = new FieldBTreeConfig();
  const key1 = { value: '10', id: 0 };
  const key2 = { value: '10', id: 1 };
  const key3 = { value: 10, id: 0 };
  const key4 = { value: true, id: 0 };
  const key5 = { value: true, id: 1 };
  const key6 = { value: false, id: 1 };
  const key7 = { value: false, id: false };
  it('works', () => {
    const unvalidType = Buffer.from([0x03]);
    const stringType = Buffer.from([0x00]);
    const nullByte = Buffer.from([0x00]);
    const bufferText = Buffer.from('text');
    const bytesWithUnvalidValueType = Buffer.concat([unvalidType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithUnvalidValueType)).toThrow();

    const bytesWithUnvalidIdType = Buffer.concat([stringType, bufferText, nullByte, unvalidType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithUnvalidIdType)).toThrow();

    const booleanType = Buffer.from([0x02]);
    const falseByte = Buffer.from([0x00]);
    const bytesWithNoZeroTerminatedString1 = Buffer.concat([booleanType, falseByte, stringType, bufferText]);
    const bytesWithNoZeroTerminatedString2 = Buffer.concat([stringType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithNoZeroTerminatedString1)).toThrow();
    expect(() => btreeConfig.bytesToKey(bytesWithNoZeroTerminatedString2)).toThrow();

    const bytesWithZeroTerminatedString = Buffer.concat([booleanType, falseByte, stringType, bufferText, nullByte]);
    const result = btreeConfig.bytesToKey(bytesWithZeroTerminatedString);
    expect(result[0].value).toBe(false);

    const result1 = btreeConfig.bytesToKey(btreeConfig.keyToBytes(key5));
    expect(result1[0].id).toBe(1);
    expect(result1[0].value).toBe(true);

    const result2 = btreeConfig.bytesToKey(btreeConfig.keyToBytes(key6));
    expect(result2[0].id).toBe(1);
    expect(result2[0].value).toBe(false);
  });
  it('should compare keys in reverse lexicographical order', () => {
    expect(btreeConfig.compareKeys(key1, key2)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key1, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key2, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key4, key3)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key3, key4)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key4, key5)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key6, key5)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key5, key6)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key6, key1)).toBeLessThan(0);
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

    const result = btreeConfig.bytesToKey(btreeConfig.keyToBytes(key3));
    expect(result[0].value).toBe(10);

    const res = btreeConfig.bytesToKey(btreeConfig.keyToBytes(key7));
    expect(res[0].id).toBe(false);
  });

  it('should serialize and deserialize a value (NodePointer) correctly (to 0)', () => {
    const bytes = btreeConfig.valueToBytes() as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    expect(bytes.length).toBe(0);
    const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedValue).toBeUndefined();
    expect(length).toBe(0);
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
  const key4 = true;
  const key5 = false;
  const key6 = 2;
  it('should compare keys in reverse lexicographical order', () => {
    expect(btreeConfig.compareKeys('b', 'a')).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys('a', 'b')).toBeLessThan(0);
    expect(btreeConfig.compareKeys('a', 'a')).toBe(0);
    expect(btreeConfig.compareKeys(key1, key2)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key1, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key2, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key2, key2)).toBe(0);
    expect(btreeConfig.compareKeys(key3, key3)).toBe(0);
    expect(btreeConfig.compareKeys(key4, key5)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key5, key4)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key5, key1)).toBeLessThan(0);

    expect(btreeConfig.compareKeys(key2, key1)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key2, key6)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(key2, key2)).toBe(0);
    expect(btreeConfig.compareKeys(key2, key3)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(key2, key5)).toBeGreaterThan(0);

    expect(btreeConfig.compareKeys(key3, key2)).toBeLessThan(0);
  });
  it('should serialize and deserialize a key correctly', () => {
    const bytes = btreeConfig.keyToBytes(key1);
    const [deserializedKey, length] = btreeConfig.bytesToKey(bytes);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedKey).toBe(key1);
    expect(length).toBe(1 /** type byte */ + key1.length + 1 /** zero terminating byte */);

    const unvalidType = Buffer.from([0x03]);
    const bufferText = Buffer.from('text');
    const bytesWithUnvalidType = Buffer.concat([unvalidType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithUnvalidType)).toThrow();

    const bytesTrue = btreeConfig.keyToBytes(true);
    expect(btreeConfig.bytesToKey(bytesTrue)[0]).toBe(true);
    const bytesFalse = btreeConfig.keyToBytes(false);
    expect(btreeConfig.bytesToKey(bytesFalse)[0]).toBe(false);

    const stringType = Buffer.from([0x00]);
    const bytesWithNoZeroTerminatedString = Buffer.concat([stringType, bufferText]);
    expect(() => btreeConfig.bytesToKey(bytesWithNoZeroTerminatedString)).toThrow();

    const result = btreeConfig.bytesToKey(btreeConfig.keyToBytes(key2));
    expect(result[0]).toBe(1);
  });
  it('should serialize and deserialize a value (NodePointer) correctly', () => {
    const value: VirtualAddressAndLength = { virtualAddress: 12345678, length: 20, maxLength: BLOCK_SIZE };
    const bytes = btreeConfig.valueToBytes(value) as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedValue).toStrictEqual(value);
    expect(length).toBe(VIRTUAL_ADDRESS_LENGTH * 3);
  });
});

describe('StringTripleVAConfig', () => {
  const btreeConfig = new StringDoubleVALBLConfig();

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

  it('should serialize and deserialize a value (DoubleVirtualAddress) correctly', () => {
    // Mock DoubleVirtualAddress as an object with two numbers
    const flag_3bit_1: CollectionPermissionSchema = { valid: true, write: true, read: false };
    const flag_3bit_2: CollectionPermissionSchema = { valid: true, write: false, read: true };
    const flag_3bit_invalid: CollectionPermissionSchema = { valid: false, write: false, read: false };
    const value: DoubleVirtualAddressLBL = {
      metadata: {
        permissionFlags: new Array<CollectionPermissionSchema>(
          flag_3bit_1,
          flag_3bit_2,
          flag_3bit_invalid,
          flag_3bit_1,
          flag_3bit_2,
          flag_3bit_invalid,
          flag_3bit_1,
          flag_3bit_2,
        ), // 8 flag maximum set in MAX_FLAGS
      },
      virtualAddress1: 12345678,
      virtualAddress2: 87654321,
      linkedBucketListBytes: Buffer.alloc(LinkedBucketList.lengthInBytes, 0x12),
    };
    const bytes = btreeConfig.valueToBytes(value) as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedValue.metadata.permissionFlags).toEqual(
      new Array<CollectionPermissionSchema>(
        flag_3bit_1,
        flag_3bit_2,
        flag_3bit_invalid,
        flag_3bit_1,
        flag_3bit_2,
        flag_3bit_invalid,
        flag_3bit_1,
        flag_3bit_2,
      ),
    );
    expect(deserializedValue.virtualAddress1).toBe(value.virtualAddress1);
    expect(deserializedValue.virtualAddress2).toBe(value.virtualAddress2);
    expect(deserializedValue.linkedBucketListBytes).toEqual(value.linkedBucketListBytes);
    expect(length).toBe(16 + LinkedBucketList.lengthInBytes + FLAGS_BYTES); // DoubleVirtualAddress is 16 bytes (8 + 8)
  });
});
describe('LogBTreeConfig', () => {
  const btreeConfig = new LogBTreeConfig();
  it('should compare keys correctly', () => {
    expect(btreeConfig.compareKeys(1, 2)).toBeLessThan(0);
    expect(btreeConfig.compareKeys(2, 1)).toBeGreaterThan(0);
    expect(btreeConfig.compareKeys(2, 2)).toBe(0);
  });

  it('should serialize and deserialize a key correctly', () => {
    const key = 1;
    const bytes = btreeConfig.keyToBytes(key);
    const [deserializedKey, length] = btreeConfig.bytesToKey(bytes);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedKey).toBe(key);
    expect(length).toBe(8);
  });

  it('should serialize and deserialize a value correctly', () => {
    const pointer: VirtualAddressAndLength = { virtualAddress: 12345678, length: 20, maxLength: BLOCK_SIZE };
    const name1 = 'collection1';
    const name2 = '2';
    const name3 = 'Collection';
    const collections: string[] = [name1, name2, name3];
    const value = { pointer: pointer, collections: collections };
    const bytes = btreeConfig.valueToBytes(value) as Buffer;
    const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
    const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(deserializedValue).toStrictEqual(value);
    expect(length).toBe(bytes.length);
  });
});

// describe('StringMetadataDoubleVAConfig', () => {
//   const btreeConfig = new StringMetadataDoubleVAConfig();

//   it('should compare keys in reverse lexicographical order', () => {
//     expect(btreeConfig.compareKeys('b', 'a')).toBeGreaterThan(0);
//     expect(btreeConfig.compareKeys('a', 'b')).toBeLessThan(0);
//     expect(btreeConfig.compareKeys('a', 'a')).toBe(0);
//   });

//   it('should serialize and deserialize a key correctly', () => {
//     const key = 'exampleKey';
//     const bytes = btreeConfig.keyToBytes(key);
//     const [deserializedKey, length] = btreeConfig.bytesToKey(bytes);

//     expect(Buffer.isBuffer(bytes)).toBe(true);
//     expect(deserializedKey).toBe(key);
//     expect(length).toBe(key.length + 1); // +1 for the null byte
//   });

//   it('should serialize and deserialize a value (MetadataAndDoubleVirtualAddress) correctly', () => {
//     const flag_3bit_1: CollectionPermissionSchema = { valid: true, write: true, read: false };
//     const flag_3bit_2: CollectionPermissionSchema = { valid: true, write: false, read: true };
//     const flag_3bit_invalid: CollectionPermissionSchema = { valid: false, write: false, read: false };

//     const value: MetadataAndDoubleVirtualAddress = {
//       metadata: {
//         permissionFlags: new Array<CollectionPermissionSchema>(
//           flag_3bit_1,
//           flag_3bit_2,
//           flag_3bit_invalid,
//           flag_3bit_1,
//           flag_3bit_2,
//           flag_3bit_invalid,
//           flag_3bit_1,
//           flag_3bit_2,
//         ), // 8 flag maximum set in MAX_FLAGS
//       },
//       virtualAddress1: 12345678,
//       virtualAddress2: 87654321,
//     };
//     const bytes = btreeConfig.valueToBytes(value) as Buffer;
//     const longBuffer = Buffer.concat([bytes, Buffer.from('test')]);
//     const [deserializedValue, length] = btreeConfig.bytesToValue(longBuffer);

//     expect(Buffer.isBuffer(bytes)).toBe(true);
//     expect(deserializedValue.metadata.permissionFlags).toEqual(
//       new Array<CollectionPermissionSchema>(
//         flag_3bit_1,
//         flag_3bit_2,
//         flag_3bit_invalid,
//         flag_3bit_1,
//         flag_3bit_2,
//         flag_3bit_invalid,
//         flag_3bit_1,
//         flag_3bit_2,
//       ),
//     );
//     expect(deserializedValue.virtualAddress1).toBe(value.virtualAddress1);
//     expect(deserializedValue.virtualAddress2).toBe(value.virtualAddress2);
//     expect(length).toBe(16 + FLAGS_BYTES);
//   });
// });
