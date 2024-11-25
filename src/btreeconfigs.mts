// @author: Rik Robben, Ward Van Nuffelen, Ilias Deschuyter
// @date: 2024-11-25

import type { BTreeConfig } from './btree.mjs';
import type { ByteString } from './bytestring.mjs';
import type { VirtualAddress } from './freeblockfile.mjs';
import { pointerToBytes, bytesToPointer } from './utils.mjs';
import type { FieldBTreeKey, IndexBTreeValue, Value } from './simpledbms.mjs';

export class FieldBTreeConfig implements BTreeConfig<FieldBTreeKey, VirtualAddress> {
  compareKeys(key1: string, key2: string): number {
    return key1.localeCompare(key2);
  }
  keyToBytes(key: string): ByteString {
    return Buffer.from(key) as ByteString;
  }
  // TO DO: implement this correctly
  valueToBytes(value: string): ByteString {
    return Buffer.from(value) as ByteString;
  }
  bytesToKey(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
  // TO DO: implement this correctly
  bytesToValue(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
}

export class CollectionBTreeConfig implements BTreeConfig<string, VirtualAddress> {
  compareKeys(key1: string, key2: string): number {
    // we use the convention that 'a' < 'b'
    return key1.localeCompare(key2);
  }
  keyToBytes(key: string): ByteString {
    const bufferNull = Buffer.from([0x00]);
    return Buffer.concat([Buffer.from(key), bufferNull]) as ByteString;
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

export class IndexBTreeConfig implements BTreeConfig<string, IndexBTreeValue> {
  compareKeys(key1: string, key2: string): number {
    return key2.localeCompare(key1);
  }
  keyToBytes(key: string): ByteString {
    return Buffer.from(key) as ByteString;
  }
  valueToBytes(value: NodePointer): ByteString {
    return pointerToBytes(value);
  }
  bytesToKey(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
  bytesToValue(startBuffer: ByteString): [NodePointer, number] {
    return [bytesToPointer(startBuffer), 8];
  }
}

//TO BE IMPLEMENTED: keyToBytes and BytesToKey
export class DocumentBTreeConfig implements BTreeConfig<Value, NodePointer> {
  compareKeys(key1: Value, key2: Value): number {
    if (typeof key1 === 'string' && typeof key2 === 'string') {
      return key2.localeCompare(key1);
    } else if (typeof key1 === 'number' && typeof key2 === 'number') {
      return key2 - key1;
    } else if (typeof key1 === 'boolean' && typeof key2 === 'boolean') {
      if (key1 === false && key2 === true) {
        return 1;
      } else if (key1 === true && key2 === false) {
        return -1;
      } else {
        return 0;
      }
    } else {
      throw new Error('Non-comparable keys.');
    }
  }
  keyToBytes(key: string): ByteString {
    return Buffer.from(key) as ByteString;
  }
  valueToBytes(value: NodePointer): ByteString {
    return pointerToBytes(value);
  }
  bytesToKey(startBuffer: ByteString): [string, number] {
    const nullByteIndex = startBuffer.indexOf(0);
    return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
  }
  bytesToValue(startBuffer: ByteString): [NodePointer, number] {
    return [bytesToPointer(startBuffer), 8];
  }
}
