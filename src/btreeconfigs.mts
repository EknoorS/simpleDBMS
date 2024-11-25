// @author: Rik Robben, Ilias Deschuyter, Ward Van Nuffelen
// @date: 2024-11-24

import type { BTreeConfig } from './btree.mjs';
import type { ByteString } from './bytestring.mjs';
import type { VirtualAddress } from './freeblockfile.mjs';
import { pointerToBytes, bytesToPointer } from './utils.mjs';
import { VIRTUAL_ADDRESS_LENGTH, type FieldBTreeKey, type Value } from './simpledbms.mjs';

// this virtualaddress is empty, it is never used
export class FieldBTreeConfig implements BTreeConfig<FieldBTreeKey, VirtualAddress> {
  // convention: string > number > boolean
  compareKeys(key1: FieldBTreeKey, key2: FieldBTreeKey): number {
    const compareValues = (v1: Value, v2: Value): number => {
      if (typeof v1 === 'string') return typeof v2 === 'string' ? v2.localeCompare(v1) : 1;
      if (typeof v1 === 'number') return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : v1 - v2;
      return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
    };
    const compareIds = (id1: Value, id2: Value): number => {
      if (typeof id1 === 'string') return typeof id2 === 'string' ? id2.localeCompare(id1) : 1;
      if (typeof id1 === 'number') return typeof id2 === 'string' ? -1 : typeof id2 === 'boolean' ? 1 : id1 - id2;
      return typeof id2 === 'boolean' ? (id1 ? 1 : 0) - (id2 ? 1 : 0) : -1;
    };
    const valueComparison = compareValues(key1.value, key2.value);
    return valueComparison !== 0 ? valueComparison : compareIds(key1.id, key2.id);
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
        valueBytes.writeBigInt64BE(BigInt(value));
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

  valueToBytes(_value: VirtualAddress): ByteString {
    const result = Buffer.alloc(0);
    return result as ByteString;
  }

  bytesToKey(byteString: ByteString): [FieldBTreeKey, number] {
    const parseBuffer = (buffer: ByteString): Value => {
      const type = buffer[0]; // The first byte indicates the type
      const valueBytes = buffer.subarray(1); // The rest contains the value
      if (type === 0) {
        return valueBytes.toString(); // String type
      } else if (type === 1) {
        return Number(valueBytes.readDoubleLE()); // Number type
      } else if (type === 2) {
        return valueBytes[0] === 0xff; // Boolean type
      } else {
        throw new Error(`Unknown type: ${type}`);
      }
    };
    // Determine the split point between value and id parts
    const valueType = byteString[0];
    let valueEnd;
    if (valueType === 0) {
      // String type: find the length of the string
      valueEnd = byteString.indexOf(0);
      if (valueEnd < 0) throw new Error('something is wrong');
    } else if (valueType === 1) {
      // Number type: fixed length (1 type byte + 8 bytes for the number)
      valueEnd = 9;
    } else if (valueType === 2) {
      // Boolean type: fixed length (1 type byte + 1 byte for the boolean)
      valueEnd = 2;
    } else {
      throw new Error(`Unknown type for value: ${valueType}`);
    }
    const valueBuffer = byteString.subarray(0, valueEnd);
    const idBuffer = byteString.subarray(valueEnd);
    return [{ value: parseBuffer(valueBuffer), id: parseBuffer(idBuffer) }, byteString.length];
  }

  bytesToValue(_startBuffer: ByteString): [VirtualAddress, number] {
    return [0, 0];
  }
}

export class CollectionBTreeConfig implements BTreeConfig<string, VirtualAddress> {
  compareKeys(key1: string, key2: string): number {
    return key2.localeCompare(key1);
  }
  keyToBytes(key: string): ByteString {
    const bufferNull = Buffer.from([0x00]);
    return Buffer.concat([Buffer.from(key), bufferNull]);
  }
  valueToBytes(value: VirtualAddress): ByteString {
    return pointerToBytes(value);
  }
  bytesToKey(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
  bytesToValue(startBuffer: ByteString): [VirtualAddress, number] {
    return [bytesToPointer(startBuffer), VIRTUAL_ADDRESS_LENGTH];
  }
}

export class IndexBTreeConfig implements BTreeConfig<string, VirtualAddress> {
  compareKeys(key1: string, key2: string): number {
    return key2.localeCompare(key1);
  }
  keyToBytes(key: string): ByteString {
    const bufferNull = Buffer.from([0x00]);
    return Buffer.concat([Buffer.from(key), bufferNull]);
  }
  valueToBytes(value: VirtualAddress): ByteString {
    return pointerToBytes(value);
  }
  bytesToKey(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
  bytesToValue(startBuffer: ByteString): [VirtualAddress, number] {
    return [bytesToPointer(startBuffer), VIRTUAL_ADDRESS_LENGTH];
  }
}

//TO BE IMPLEMENTED: keyToBytes and BytesToKey
export class DocumentBTreeConfig implements BTreeConfig<Value, VirtualAddress> {
  compareKeys(key1: Value, key2: Value): number {
    const compareIds = (id1: Value, id2: Value): number => {
      if (typeof id1 === 'string') return typeof id2 === 'string' ? id2.localeCompare(id1) : 1;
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
        valueBytes.writeBigInt64BE(BigInt(value));
      } else {
        typeBytes[0] = 2;
        valueBytes = Buffer.from([value ? 0xff : 0x00]);
      }
      return Buffer.concat([typeBytes, valueBytes]);
    };
    return toBuffer(key) as ByteString;
  }
  valueToBytes(value: VirtualAddress): ByteString {
    return pointerToBytes(value);
  }
  bytesToKey(byteString: ByteString): [Value, number] {
    const parseBuffer = (buffer: ByteString): Value => {
      const type = buffer[0]; // The first byte indicates the type
      const valueBytes = buffer.subarray(1); // The rest contains the value
      if (type === 0) {
        return valueBytes.toString(); // String type
      } else if (type === 1) {
        return Number(valueBytes.readDoubleLE()); // Number type
      } else if (type === 2) {
        return valueBytes[0] === 0xff; // Boolean type
      } else {
        throw new Error(`Unknown type: ${type}`);
      }
    };
    // Determine the split point between value and id parts
    const valueType = byteString[0];
    let valueEnd;
    if (valueType === 0) {
      // String type: find the length of the string
      valueEnd = byteString.indexOf(0);
      if (valueEnd < 0) throw new Error('something is wrong');
    } else if (valueType === 1) {
      // Number type: fixed length (1 type byte + 8 bytes for the number)
      valueEnd = 9;
    } else if (valueType === 2) {
      // Boolean type: fixed length (1 type byte + 1 byte for the boolean)
      valueEnd = 2;
    } else {
      throw new Error(`Unknown type for value: ${valueType}`);
    }
    const keyBuffer = byteString.subarray(0, valueEnd);
    return [parseBuffer(keyBuffer), byteString.length];
  }
  bytesToValue(startBuffer: ByteString): [VirtualAddress, number] {
    return [bytesToPointer(startBuffer), VIRTUAL_ADDRESS_LENGTH];
  }
}
