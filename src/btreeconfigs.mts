// @author: Rik Robben, Ilias Deschuyter, Ward Van Nuffelen, Mats Vanhamel
// @date: 2025-03-21

import type { BTreeConfig } from './btree.mjs';
import type { ByteString } from './bytestring.mjs';
import type { VirtualAddress } from './freeblockfile.mjs';
import { pointerToBytes, bytesToPointer } from './utils.mjs';
import {
  VIRTUAL_ADDRESS_LENGTH,
  type FieldBTreeKey,
  type Value,
  FLAGS_BYTES,
  permissionSchemaKeys,
  type CollectionPermissionSchema,
  type TripleVirtualAddressLBL,
  type VirtualAddressAndLength,
  type FatPointerAndCollectionList,
} from './simpledbms.mjs';
import { compressFlags, decompressFlags } from './accesscontrol.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';

const zeroBuffer = Buffer.alloc(0) as ByteString;
// this virtualaddress is empty, it is never used
export class FieldBTreeConfig implements BTreeConfig<FieldBTreeKey, void> {
  // convention: string > number > boolean
  compareKeys(key1: FieldBTreeKey, key2: FieldBTreeKey): number {
    const compareValues = (v1: Value, v2: Value): number => {
      if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
      else if (typeof v1 === 'number') return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : v1 - v2;
      else return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
    };

    const valueComparison = compareValues(key1.value, key2.value);
    return valueComparison !== 0 ? valueComparison : compareValues(key1.id, key2.id);
  }

  keyToBytes(key: FieldBTreeKey): ByteString {
    const toBuffer = (value: Value): Buffer => {
      const typeBytes = Buffer.alloc(1);
      let valueBytes;

      if (typeof value === 'string') {
        typeBytes[0] = 0;
        const bufferNull = Buffer.from([0x00]);
        valueBytes = Buffer.concat([Buffer.from(value), bufferNull]);
      } else if (typeof value === 'number') {
        typeBytes[0] = 1;
        valueBytes = Buffer.alloc(8);
        valueBytes.writeDoubleLE(value);
      } else {
        typeBytes[0] = 2;
        valueBytes = Buffer.from([value ? 0xff : 0x00]);
      }

      return Buffer.concat([typeBytes, valueBytes]);
    };

    const valueBuffer = toBuffer(key.value);
    const idBuffer = toBuffer(key.id);

    return Buffer.concat([valueBuffer, idBuffer]) as ByteString;
  }

  valueToBytes(_value: void): ByteString {
    return zeroBuffer;
  }

  bytesToKey(byteString: ByteString): [FieldBTreeKey, number] {
    const parseBuffer = (buffer: ByteString): Value => {
      const type = buffer[0]; // The first byte indicates the type
      const valueBytes = buffer.subarray(1); // The rest contains the value

      if (type === 0) {
        // String type: ends at the first null byte
        const nullIndex = valueBytes.indexOf(0x00);
        /* c8 ignore next unreachable */
        if (nullIndex < 0) throw new Error('Invalid string: missing null termination');
        return valueBytes.subarray(0, nullIndex).toString();
      } else if (type === 1) {
        // Number type: 8 bytes follow the type byte
        return Number(valueBytes.readDoubleLE());
      } else if (type === 2) {
        // Boolean type: single byte follows the type byte
        return valueBytes[0] === 0xff;
      } /* c8 ignore next 2 unreachable */ else {
        throw new Error(`Unknown type: ${type}`);
      }
    };

    // Determine the split point between value and id parts
    const valueType = byteString[0];
    let valueEnd: number;

    if (valueType === 0) {
      // String type: find the length of the string
      valueEnd = byteString.indexOf(0x00, 1) + 1; // Include the null termination byte
      if (valueEnd <= 0) throw new Error('Invalid string value: no null termination found');
    } else if (valueType === 1) {
      /* c8 ignore next unreachable */
      // Number type: fixed length (1 type byte + 8 bytes for the number)
      valueEnd = 9;
    } else if (valueType === 2) {
      // Boolean type: fixed length (1 type byte + 1 byte for the boolean)
      valueEnd = 2;
    } else {
      /* c8 ignore next 4 unreachable */
      throw new Error(`Unknown type for value: ${valueType}`);
    }

    // Parse the value buffer
    const valueBuffer = byteString.subarray(0, valueEnd);

    // Determine the type of the ID part
    const idType = byteString[valueEnd];
    let idEnd: number;

    if (idType === 0) {
      // String type
      idEnd = byteString.indexOf(0x00, valueEnd + 1) + 1;
      /* c8 ignore next unreachable */
      if (idEnd <= valueEnd) throw new Error('Invalid ID string: no null termination found');
    } else if (idType === 1) {
      // Number type
      idEnd = valueEnd + 1 + 8; // Type byte + 8 bytes for the number
    } else if (idType === 2) {
      // Boolean type
      idEnd = valueEnd + 1 + 1; // Type byte + 1 byte for the boolean
    } else throw new Error(`Unknown type for ID: ${idType}`);

    // Parse the ID buffer
    const idBuffer = byteString.subarray(valueEnd, idEnd);

    // `end` is the index of the last byte processed
    const end = idEnd;

    return [{ value: parseBuffer(valueBuffer), id: parseBuffer(idBuffer) }, end];
  }

  bytesToValue(_startBuffer: ByteString): [void, number] {
    return [undefined, 0];
  }
}

// This config is used for the CollectionBTree and the IndexBTree
export class StringVAConfig implements BTreeConfig<string, VirtualAddress> {
  compareKeys(key1: string, key2: string): number {
    return key1.localeCompare(key2);
  }
  keyToBytes(key: string): ByteString {
    const keyBuffer = Buffer.from(key);
    /* c8 ignore next unreachable */
    if (keyBuffer.indexOf(0) !== -1) throw new Error(`String contains a null byte: ${keyBuffer.toString()}`);
    const bufferNull = Buffer.from([0x00]);
    return Buffer.concat([keyBuffer, bufferNull]);
  }
  valueToBytes(value: VirtualAddress): ByteString {
    return pointerToBytes(value);
  }
  bytesToKey(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0x00);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
  bytesToValue(startBuffer: ByteString): [VirtualAddress, number] {
    return [bytesToPointer(startBuffer), 8];
  }
}

export class DocumentBTreeConfig implements BTreeConfig<Value, VirtualAddressAndLength> {
  compareKeys(key1: Value, key2: Value): number {
    const compareIds = (id1: Value, id2: Value): number => {
      if (typeof id1 === 'string') return typeof id2 === 'string' ? id1.localeCompare(id2) : 1;
      if (typeof id1 === 'number') return typeof id2 === 'string' ? -1 : typeof id2 === 'boolean' ? 1 : id1 - id2;
      return typeof id2 === 'boolean' ? (id1 ? 1 : 0) - (id2 ? 1 : 0) : -1;
    };
    return compareIds(key1, key2);
  }
  keyToBytes(key: Value): ByteString {
    const toBuffer = (value: Value): Buffer => {
      const typeBytes = Buffer.alloc(1);
      let valueBytes;
      if (typeof value === 'string') {
        typeBytes[0] = 0;
        const bufferNull = Buffer.from([0x00]);
        valueBytes = Buffer.concat([Buffer.from(value), bufferNull]);
      } else if (typeof value === 'number') {
        typeBytes[0] = 1;
        valueBytes = Buffer.alloc(8);
        valueBytes.writeDoubleLE(value);
      } else {
        typeBytes[0] = 2;
        valueBytes = Buffer.from([value ? 0xff : 0x00]);
      }
      return Buffer.concat([typeBytes, valueBytes]);
    };
    return toBuffer(key) as ByteString;
  }
  valueToBytes(value: VirtualAddressAndLength): ByteString {
    const bytes = Buffer.alloc(8 * 3);
    bytes.writeDoubleLE(value.virtualAddress, 0);
    bytes.writeDoubleLE(value.length, VIRTUAL_ADDRESS_LENGTH);
    bytes.writeDoubleLE(value.maxLength, VIRTUAL_ADDRESS_LENGTH * 2);
    return bytes as ByteString;
  }
  bytesToKey(byteString: ByteString): [Value, number] {
    const parseBuffer = (buffer: ByteString): Value => {
      const type = buffer[0]; // The first byte indicates the type

      const valueBytes = buffer.subarray(1); // The rest contains the value
      if (type === 0) {
        const nullIndex = valueBytes.indexOf(0x00);
        /* c8 ignore next unreachable */
        if (nullIndex === -1) throw new Error('String value is not properly null-terminated');
        return valueBytes.subarray(0, nullIndex).toString(); // Extract the string up to the null terminator
      } else if (type === 1) {
        return Number(valueBytes.readDoubleLE());
      } else if (type === 2) {
        return valueBytes[0] === 0xff;
      } /* c8 ignore next 2 unreachable */ else {
        throw new Error(`Unknown type: ${type}`);
      }
    };

    // Determine the split point between value and ID parts
    const valueType = byteString[0];
    let valueEnd;
    if (valueType === 0) {
      // String type: find the length of the string
      valueEnd = byteString.subarray(1).indexOf(0x00);
      if (valueEnd < 0) throw new Error('String value is not properly null-terminated');
      valueEnd += 2; // because subarray has been taken AND because indices start at 0
    } else if (valueType === 1) {
      // Number type: fixed length (1 type byte + 8 bytes for the number)
      valueEnd = 9;
    } else if (valueType === 2) {
      // Boolean type: fixed length (1 type byte + 1 byte for the boolean)
      valueEnd = 2;
    } else {
      throw new Error(`Unknown type for value: ${valueType}`);
    }

    // Extract and parse the value
    const keyBuffer = byteString.subarray(0, valueEnd);
    return [parseBuffer(keyBuffer), valueEnd];
  }
  bytesToValue(startBuffer: ByteString): [VirtualAddressAndLength, number] {
    const pointer = startBuffer.readDoubleLE(0);
    const length = startBuffer.readDoubleLE(VIRTUAL_ADDRESS_LENGTH);
    const maxLength = startBuffer.readDoubleLE(VIRTUAL_ADDRESS_LENGTH * 2);
    return [{ virtualAddress: pointer, length: length, maxLength: maxLength }, VIRTUAL_ADDRESS_LENGTH * 3];
  }
}

export class StringTripleVALBLConfig implements BTreeConfig<string, TripleVirtualAddressLBL> {
  compareKeys(key1: string, key2: string): number {
    return key1.localeCompare(key2);
  }
  keyToBytes(key: string): ByteString {
    const keyBuffer = Buffer.from(key);
    /* c8 ignore next unreachable */
    if (keyBuffer.indexOf(0) !== -1) throw new Error(`String contains a null byte: ${keyBuffer.toString()}`);
    const bufferNull = Buffer.from([0x00]);
    return Buffer.concat([keyBuffer, bufferNull]);
  }
  valueToBytes(value: TripleVirtualAddressLBL): ByteString {
    return Buffer.concat([
      compressFlags(value.metadata.permissionFlags, FLAGS_BYTES),
      pointerToBytes(value.virtualAddress1) as Buffer,
      pointerToBytes(value.virtualAddress2) as Buffer,
      pointerToBytes(value.virtualAddress3) as Buffer,
      value.linkedBucketListBytes as Buffer,
    ]);
  }
  bytesToKey(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0x00);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
  bytesToValue(startBuffer: ByteString): [TripleVirtualAddressLBL, number] {
    const flags = decompressFlags<CollectionPermissionSchema>(
      startBuffer.subarray(0, FLAGS_BYTES) as Buffer,
      permissionSchemaKeys,
    );
    const va1 = bytesToPointer(startBuffer.subarray(FLAGS_BYTES, FLAGS_BYTES + 8));
    const va2 = bytesToPointer(startBuffer.subarray(FLAGS_BYTES + 8, FLAGS_BYTES + 16));
    const va3 = bytesToPointer(startBuffer.subarray(FLAGS_BYTES + 26, FLAGS_BYTES + 24));
    const va4 = startBuffer.subarray(FLAGS_BYTES + 24, FLAGS_BYTES + 24 + LinkedBucketList.lengthInBytes);
    return [
      {
        metadata: { permissionFlags: flags },
        virtualAddress1: va1,
        virtualAddress2: va2,
        virtualAddress3: va3,
        linkedBucketListBytes: va4,
      },
      24 + LinkedBucketList.lengthInBytes + FLAGS_BYTES,
    ];
  }
}

export class LogBTreeConfig implements BTreeConfig<number, FatPointerAndCollectionList> {
  compareKeys(key1: number, key2: number): number {
    return key1 - key2;
  }
  keyToBytes(key: number): ByteString {
    const valueBytes = Buffer.alloc(8);
    valueBytes.writeDoubleLE(key);
    return valueBytes as ByteString;
  }
  valueToBytes(value: FatPointerAndCollectionList): ByteString {
    const stringBuffer = Buffer.concat(value.collections.map((str) => Buffer.from(str + '\0')));

    const totalLength = 4 + 24 + stringBuffer.length;
    const buffer = Buffer.alloc(totalLength);

    buffer.writeUInt32LE(totalLength, 0);

    // Store fat pointer fields (8 bytes each, 24 bytes in total)
    buffer.writeDoubleLE(value.pointer.virtualAddress, 4);
    buffer.writeDoubleLE(value.pointer.length, 12);
    buffer.writeDoubleLE(value.pointer.maxLength, 20);

    // Store collections after the fat pointer
    stringBuffer.copy(buffer, 28);

    return buffer;
  }
  bytesToKey(startBuffer: ByteString): [number, number] {
    return [Number(startBuffer.readDoubleLE()), 8];
  }
  bytesToValue(startBuffer: ByteString): [FatPointerAndCollectionList, number] {
    const buffer = startBuffer as Buffer;

    // Read total length of the buffer
    const totalLength = buffer.readUInt32LE(0);

    // Read fat pointer fields
    const virtualAddress = Number(buffer.readDoubleLE(4));
    const length = Number(buffer.readDoubleLE(12));
    const maxLength = Number(buffer.readDoubleLE(20));
    const pointer: VirtualAddressAndLength = { virtualAddress, length, maxLength };

    // Read collections using null termination
    const collectionsBuffer = buffer.slice(28, totalLength);
    const collections = collectionsBuffer
      .toString('utf-8')
      .split('\0')
      .filter((s) => s.length > 0);

    return [{ pointer, collections }, totalLength];
  }
}
