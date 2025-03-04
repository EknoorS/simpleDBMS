import assert from 'assert';
import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
/**
 * This is a util that allows you to efficiently save and remove fixed-sized elements.
 * First implementation: just a doubly linked list (1 element per bucket)
 * Entry data structure: list_head: VA, element_size: f64
 * Each bucket has an additional data srtucture: prev: VA, next: VA,
 */
export class LinkedBucketList {
  public static lengthInBytes = 16;
  static bucketOverheadLength = 16;

  // blockfile ref
  private fbf: BlockFile;
  private thisAddress: VirtualAddress | undefined;

  // entry state
  private firstBucketAddress: VirtualAddress;
  private elementSize: number;
  //private elementsPerBucket: number = 1;

  // settings
  private bucketSize: number;
  private bucketPrevOffset: number;
  private bucketNextOffset: number;

  private constructor(fbf: BlockFile, fba: VirtualAddress, es: number) {
    this.fbf = fbf;
    this.firstBucketAddress = fba;
    this.elementSize = es;
    const contentSize = this.elementSize;
    this.bucketPrevOffset = contentSize;
    this.bucketNextOffset = contentSize + 8;
    this.bucketSize = contentSize + LinkedBucketList.bucketOverheadLength;
    return this;
  }
  public static create(bf: BlockFile, address: VirtualAddress | undefined, elementSizeinBytes: number) {
    const LBL = new LinkedBucketList(bf, 0, elementSizeinBytes);
    LBL.thisAddress = address;
    return LBL;
  }
  public static async fromBytes(
    bf: BlockFile,
    address: VirtualAddress | undefined,
    buf?: ByteString,
    startInBuffer = 0,
  ) {
    if (buf === undefined && address === undefined) throw new Error('Not enough information');
    if (buf === undefined) buf = await bf.read(address!, LinkedBucketList.lengthInBytes);
    const firstBucketAddress = buf.readDoubleLE(startInBuffer);
    const elementSize = buf.readDoubleLE(startInBuffer + 8);
    const LBL = new LinkedBucketList(bf, firstBucketAddress, elementSize);
    return LBL;
  }
  public toBytes(buf = Buffer.allocUnsafe(LinkedBucketList.lengthInBytes), startInBuffer = 0) {
    buf.writeDoubleLE(this.firstBucketAddress, startInBuffer);
    buf.writeDoubleLE(this.elementSize, startInBuffer + 8);
    return buf as ByteString;
  }
  public save(newAddress = this.thisAddress): Promise<void> {
    assert(newAddress !== undefined);
    this.thisAddress = newAddress;
    return this.fbf.write(newAddress, this.toBytes());
  }
  public async insert(element: ByteString): Promise<[elementA: VirtualAddress, bucketA: VirtualAddress]> {
    assert(element.length === this.elementSize);
    const bucketAddress = await this.fbf.alloc(this.bucketSize);
    const toWrite = Buffer.allocUnsafe(this.bucketSize);
    element.copy(toWrite);
    toWrite.writeDoubleLE(0, this.bucketPrevOffset);
    toWrite.writeDoubleLE(this.firstBucketAddress, this.bucketNextOffset);
    await this.fbf.write(bucketAddress, toWrite);

    if (this.firstBucketAddress !== 0) {
      const buf8 = Buffer.allocUnsafe(8);
      buf8.writeDoubleLE(bucketAddress);
      await this.fbf.write(this.firstBucketAddress + this.bucketPrevOffset, buf8);
    }
    this.firstBucketAddress = bucketAddress;
    return [bucketAddress, bucketAddress];
  }
  public async remove(address: [elementA: VirtualAddress, bucketA: VirtualAddress]): Promise<void> {
    assert(address[0] === address[1]);
    const buf = await this.fbf.read(address[1], this.bucketSize);
    const prev = buf.readDoubleLE(this.bucketPrevOffset);
    const next = buf.readDoubleLE(this.bucketNextOffset);
    await this.fbf.free(address[1], this.bucketSize);
    if (prev === 0) {
      this.firstBucketAddress = next;
    } else {
      const buf8 = Buffer.allocUnsafe(8);
      buf8.writeDoubleLE(next);
      await this.fbf.write(prev + this.bucketNextOffset, buf8);
    }
    if (next !== 0) {
      const buf8 = Buffer.allocUnsafe(8);
      buf8.writeDoubleLE(prev);
      await this.fbf.write(next + this.bucketPrevOffset, buf8);
    }
  }
  public async clear(): Promise<void> {
    let next = this.firstBucketAddress;
    while (next !== 0) {
      const buf = await this.fbf.read(next + this.bucketNextOffset, 8);
      await this.fbf.free(next, this.bucketSize);
      next = buf.readDoubleLE();
    }
    this.firstBucketAddress = 0;
  }

  public getElementSize(): number {
    return this.elementSize;
  }
}
