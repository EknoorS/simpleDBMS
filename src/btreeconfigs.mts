// @author: Rik Robben
// @date: 2024-11-23

import type { BTreeConfig } from './btree.mjs';
import type { ByteString } from './bytestring.mjs';
import type { VirtualAddress } from './freeblockfile.mjs';
import { pointerToBytes, bytesToPointer } from './utils.mjs';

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
