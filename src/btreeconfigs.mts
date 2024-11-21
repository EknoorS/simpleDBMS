// @author: Rik Robben
// @date: 2024-11-21

import type { BTreeConfig, NodePointer } from './btree.mjs';
import type { ByteString } from './freeblockfile.mjs';
import { pointerToBytes, bytesToPointer } from './utils.mjs';

export class CollectionBTreeConfig implements BTreeConfig<string, NodePointer> {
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
