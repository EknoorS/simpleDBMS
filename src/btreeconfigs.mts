// @author: Rik Robben, Ilias Deschuyter, Ward Van Nuffelen
// @date: 2024-11-28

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
      if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
      if (typeof v1 === 'number') return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : v1 - v2;
      return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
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
        // String type: ends at the first null byte
        const nullIndex = valueBytes.indexOf(0x00, 1);
        if (nullIndex < 0) throw new Error('Invalid string: missing null termination');
        return valueBytes.subarray(0, nullIndex).toString();
      } else if (type === 1) {
        // Number type: 8 bytes follow the type byte
        return Number(valueBytes.readBigInt64BE());
      } else if (type === 2) {
        // Boolean type: single byte follows the type byte
        return valueBytes[0] === 0xff;
      } else {
        throw new Error(`Unknown type: ${type}`);
      }
    };

    // Determine the split point between value and id parts
    const valueType = byteString[0];
    let valueEnd: number;

    if (valueType === 0) {
      // String type: find the length of the string
      valueEnd = byteString.indexOf(0x001, 1) + 1; // Include the null termination byte
      if (valueEnd <= 0) throw new Error('Invalid string value: no null termination found');
    } else if (valueType === 1) {
      // Number type: fixed length (1 type byte + 8 bytes for the number)
      valueEnd = 9;
    } else if (valueType === 2) {
      // Boolean type: fixed length (1 type byte + 1 byte for the boolean)
      valueEnd = 2;
    } else {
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
      if (idEnd <= valueEnd) throw new Error('Invalid ID string: no null termination found');
    } else if (idType === 1) {
      // Number type
      idEnd = valueEnd + 1 + 8; // Type byte + 8 bytes for the number
    } else if (idType === 2) {
      // Boolean type
      idEnd = valueEnd + 1 + 1; // Type byte + 1 byte for the boolean
    } else {
      throw new Error(`Unknown type for ID: ${idType}`);
    }

    // Parse the ID buffer
    const idBuffer = byteString.subarray(valueEnd, idEnd);

    // `end` is the index of the last byte processed
    const end = idEnd;

    return [{ value: parseBuffer(valueBuffer), id: parseBuffer(idBuffer) }, end];
  }

  bytesToValue(_startBuffer: ByteString): [VirtualAddress, number] {
    return [0, 0];
  }
}

// This config is used for the CollectionBTree and the IndexBTree
export class StringVAConfig implements BTreeConfig<string, VirtualAddress> {
  compareKeys(key1: string, key2: string): number {
    return key1.localeCompare(key2);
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
    return [bytesToPointer(startBuffer), 8];
  }
}

export class DocumentBTreeConfig implements BTreeConfig<Value, VirtualAddress> {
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
        // String type: Locate the null terminator to extract the string
        const nullIndex = valueBytes.indexOf(0);
        if (nullIndex === -1) throw new Error('String value is not properly null-terminated');
        return valueBytes.subarray(0, nullIndex).toString(); // Extract the string up to the null terminator
      } else if (type === 1) {
        // Number type: Read BigInt (8 bytes)
        return Number(valueBytes.readBigInt64BE());
      } else if (type === 2) {
        // Boolean type: Interpret the byte as true/false
        return valueBytes[0] === 0xff;
      } else {
        throw new Error(`Unknown type: ${type}`);
      }
    };

    // Determine the split point between value and ID parts
    const valueType = byteString[0];
    let valueEnd;
    if (valueType === 0) {
      // String type: find the null terminator (type byte + string + null byte)
      const nullIndex = byteString.subarray(1).indexOf(0);
      if (nullIndex === -1) throw new Error('String value is not properly null-terminated');
      valueEnd = 1 + nullIndex + 1; // Type byte + string bytes + null byte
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
    const parsedValue = parseBuffer(keyBuffer);

    return [parsedValue, valueEnd]; // Return the parsed value and its length
  }
  bytesToValue(startBuffer: ByteString): [VirtualAddress, number] {
    return [bytesToPointer(startBuffer.subarray(0, VIRTUAL_ADDRESS_LENGTH)), VIRTUAL_ADDRESS_LENGTH];
  }
}
