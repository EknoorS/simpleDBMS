// @author: Rik Robben
// @date: 2024-11-23

import type { BTreeConfig, NodePointer } from './btree.mjs';
import type { ByteString } from './bytestring.mjs';
import { pointerToBytes, bytesToPointer } from './utils.mjs';

export class CollectionBTreeConfig implements BTreeConfig<string, NodePointer> {
  compareKeys(key1: string, key2: string): number {
    // we use the convention that 'a' < 'b'
    return key1.localeCompare(key2);
  }
  keyToBytes(key: string): ByteString {
    const bufferNull = Buffer.from([0x00]);
    Buffer.concat([Buffer.from(key), bufferNull]);
    return Buffer.concat([Buffer.from(key), bufferNull]) as ByteString;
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
