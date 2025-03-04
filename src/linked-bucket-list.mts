// @author Vladislav Morozov
// @date 2025-02-21
import assert from 'assert';
import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
/**
 * This is a util that allows you to efficiently save and remove fixed-sized elements.
 *
 * Entry data structure: list_head: VA, unfull_bucket: VA, element_size: u32, elements_per_bucket: u32
 * Each bucket has an additional data structure: prev: VA, next: VA, prev_unfull: VA, next_unfull: VA, count: u32, full_list: u8[]
 */
// export class LinkedBucketList {
//   public static lengthInBytes = 24;

//   // blockfile ref
//   private fbf: BlockFile;
//   private thisAddress: VirtualAddress | undefined;

//   // entry state
//   private firstBucketAddress: VirtualAddress;
//   private firstUnfullBucket: VirtualAddress;
//   private elementSize: number;
//   private elementsPerBucket: number;

//   // settings
//   private bucketSize: number;
//   private bucketContentLength: number;
//   private bucketOverheadLength: number;
//   private bucketPrevOffset: number;
//   private bucketNextOffset: number;
//   private bucketPrevUnfullOffset: number;
//   private bucketNextUnfullOffset: number;
//   private bucketCountOffset: number;
//   private bucketFullListOffset: number;

//   private constructor(fbf: BlockFile, fba: VirtualAddress, uba: VirtualAddress, es: number, epb: number) {
//     this.fbf = fbf;
//     this.firstBucketAddress = fba;
//     this.firstUnfullBucket = uba;
//     this.elementSize = es;
//     this.elementsPerBucket = epb;
//     this.bucketContentLength = this.elementSize * this.elementsPerBucket;
//     this.bucketPrevOffset = 0;
//     this.bucketNextOffset = 8;
//     this.bucketPrevUnfullOffset = 16;
//     this.bucketNextUnfullOffset = 24;
//     this.bucketCountOffset = 32;
//     this.bucketFullListOffset = 36;
//     this.bucketOverheadLength = 36 + epb;
//     this.bucketSize = this.bucketContentLength + this.bucketOverheadLength;
//     return this;
//   }

//   public getElementSize() {
//     return this.elementSize;
//   }
//   /**
//    * Creates a new bucketList in the BlockFile. Call `save` to write it or, if you didn't use an address, `toBytes`.
//    */
//   public static create(
//     bf: BlockFile,
//     address: VirtualAddress | undefined,
//     elementSizeinBytes: number,
//     elementsPerBucket: number,
//   ) {
//     const LBL = new LinkedBucketList(bf, 0, 0, elementSizeinBytes, elementsPerBucket);
//     LBL.thisAddress = address;
//     return LBL;
//   }
//   /**
//    * Reads the bucketList entry structure from the file or a buffer.
//    */
//   public static async fromBytes(
//     bf: BlockFile,
//     address: VirtualAddress | undefined,
//     buf?: ByteString,
//     startInBuffer = 0,
//   ) {
//     if (buf === undefined && address === undefined) throw new Error('Not enough information');
//     if (buf === undefined) buf = await bf.read(address!, LinkedBucketList.lengthInBytes);
//     const firstBucketAddress = buf.readDoubleLE(startInBuffer);
//     const unfullBucketAddress = buf.readDoubleLE(startInBuffer + 8);
//     const elementSize = buf.readUInt32LE(startInBuffer + 16);
//     const elementsPerBucket = buf.readUInt32LE(startInBuffer + 20);
//     const LBL = new LinkedBucketList(bf, firstBucketAddress, unfullBucketAddress, elementSize, elementsPerBucket);
//     LBL.thisAddress = address;
//     return LBL;
//   }
//   public toBytes(buf = Buffer.allocUnsafe(LinkedBucketList.lengthInBytes), startInBuffer = 0) {
//     buf.writeDoubleLE(this.firstBucketAddress, startInBuffer);
//     buf.writeDoubleLE(this.firstUnfullBucket, startInBuffer + 8);
//     buf.writeUInt32LE(this.elementSize, startInBuffer + 16);
//     buf.writeUInt32LE(this.elementsPerBucket, startInBuffer + 20);
//     return buf as ByteString;
//   }
//   public save(newAddress = this.thisAddress): Promise<void> {
//     assert(newAddress !== undefined);
//     this.thisAddress = newAddress;
//     return this.fbf.write(newAddress, this.toBytes());
//   }
//   /**
//    * Insert an element into the list.
//    * @param element - buffer to insert. Must be the length of an element of this list.
//    * @returns address of the element where it was inserted and address of the bucket it was inserted into (for deleting it)
//    */
//   public async insert(element: ByteString): Promise<[elementA: VirtualAddress, bucketA: VirtualAddress]> {
//     assert(element.length === this.elementSize);
//     if (this.firstUnfullBucket === 0) {
//       const bucketAddress = await this.fbf.alloc(this.bucketSize, true);
//       // Write into the last slot to make a nice 1 buffer write.
//       const writeLength = this.elementSize + this.bucketOverheadLength;
//       const writeOffset = this.elementSize * (this.elementsPerBucket - 1);
//       const toWrite = Buffer.allocUnsafe(writeLength);
//       element.copy(toWrite);
//       toWrite.writeDoubleLE(0, this.bucketPrevOffset + this.elementSize);
//       toWrite.writeDoubleLE(this.firstBucketAddress, this.bucketNextOffset + this.elementSize);
//       toWrite.writeDoubleLE(0, this.bucketPrevUnfullOffset + this.elementSize);
//       toWrite.writeDoubleLE(0, this.bucketNextUnfullOffset + this.elementSize);
//       toWrite.writeUInt32LE(1, this.bucketCountOffset + this.elementSize);
//       // Only last slot is full
//       for (let o = 0; o < this.elementsPerBucket - 1; o++)
//         toWrite[o + this.bucketFullListOffset + this.elementSize] = 0;
//       toWrite[this.bucketFullListOffset + this.elementSize + this.elementsPerBucket - 1] = 1;

//       await this.fbf.write(bucketAddress + writeOffset, toWrite);

//       if (this.firstBucketAddress !== 0) {
//         const buf8 = Buffer.allocUnsafe(8);
//         buf8.writeDoubleLE(bucketAddress);
//         await this.fbf.write(this.firstBucketAddress + this.bucketContentLength + this.bucketPrevOffset, buf8);
//       }
//       this.firstBucketAddress = bucketAddress;
//       if (this.elementsPerBucket > 1) this.firstUnfullBucket = bucketAddress;
//       return [bucketAddress + writeOffset, bucketAddress];
//     } else {
//       // Find a slot and insert
//       const address = this.firstUnfullBucket;
//       const buf = await this.fbf.read(address + this.bucketContentLength, this.bucketOverheadLength);
//       let count = buf.readUInt32LE(this.bucketCountOffset);
//       let index = 0;
//       for (; index < this.elementsPerBucket; index++) if (buf[this.bucketFullListOffset + index] === 0) break;
//       assert(index < this.elementsPerBucket);
//       const toWrite = Buffer.from(buf as Buffer);
//       toWrite[this.bucketFullListOffset + index] = 1;
//       count++;
//       toWrite.writeUInt32LE(count, this.bucketCountOffset);
//       if (count === this.elementsPerBucket) {
//         // Became full
//         this.firstUnfullBucket = buf.readDoubleLE(this.bucketNextUnfullOffset);
//         toWrite.writeDoubleLE(0, this.bucketNextUnfullOffset);
//         if (this.firstUnfullBucket !== 0) {
//           const buf8 = Buffer.allocUnsafe(8);
//           buf8.writeDoubleLE(0);
//           await this.fbf.write(this.firstUnfullBucket + this.bucketContentLength + this.bucketPrevUnfullOffset, buf8);
//         }
//       }
//       await this.fbf.write(address + this.elementSize * index, element);
//       await this.fbf.write(address + this.bucketContentLength, toWrite);
//       return [address + this.elementSize * index, address];
//     }
//   }
//   /**
//    * Removes an element from the list just by an address. The bucket must be from this list.
//    * @param address of the element and address of the bucket it is in.
//    */
//   public async remove(address: [elementA: VirtualAddress, bucketA: VirtualAddress]): Promise<void> {
//     assert((address[0] - address[1]) % this.elementSize === 0);
//     const buf = await this.fbf.read(address[1] + this.bucketContentLength, this.bucketOverheadLength);
//     const index = (address[0] - address[1]) / this.elementSize;
//     assert(buf[index + this.bucketFullListOffset] === 1);
//     let count = buf.readUInt32LE(this.bucketCountOffset);
//     count--;
//     if (count > 0) {
//       const toWrite = Buffer.from(buf as Buffer);
//       toWrite[index + this.bucketFullListOffset] = 0;
//       if (count === this.elementsPerBucket - 1) {
//         // Became unfull
//         if (this.firstUnfullBucket) {
//           const buf8 = Buffer.allocUnsafe(8);
//           buf8.writeDoubleLE(address[1]);
//           await this.fbf.write(this.firstUnfullBucket + this.bucketContentLength + this.bucketPrevUnfullOffset, buf8);
//         }
//         toWrite.writeDoubleLE(this.firstUnfullBucket, this.bucketNextUnfullOffset);
//         this.firstUnfullBucket = address[1];
//       }
//       toWrite.writeUInt32LE(count, this.bucketCountOffset);
//       await this.fbf.write(address[1] + this.bucketContentLength, toWrite);
//     } else {
//       const prev = buf.readDoubleLE(this.bucketPrevOffset);
//       const next = buf.readDoubleLE(this.bucketNextOffset);
//       const prevU = buf.readDoubleLE(this.bucketPrevUnfullOffset);
//       const nextU = buf.readDoubleLE(this.bucketNextUnfullOffset);
//       await this.fbf.free(address[1], this.bucketSize);
//       if (prev === 0) {
//         this.firstBucketAddress = next;
//       } else {
//         const buf8 = Buffer.allocUnsafe(8);
//         buf8.writeDoubleLE(next);
//         await this.fbf.write(prev + this.bucketContentLength + this.bucketNextOffset, buf8);
//       }
//       if (next !== 0) {
//         const buf8 = Buffer.allocUnsafe(8);
//         buf8.writeDoubleLE(prev);
//         await this.fbf.write(next + this.bucketContentLength + this.bucketPrevOffset, buf8);
//       }
//       if (prevU === 0) {
//         this.firstUnfullBucket = nextU;
//       } else {
//         const buf8 = Buffer.allocUnsafe(8);
//         buf8.writeDoubleLE(nextU);
//         await this.fbf.write(prevU + this.bucketContentLength + this.bucketNextUnfullOffset, buf8);
//       }
//       if (nextU !== 0) {
//         const buf8 = Buffer.allocUnsafe(8);
//         buf8.writeDoubleLE(prevU);
//         await this.fbf.write(nextU + this.bucketContentLength + this.bucketPrevUnfullOffset, buf8);
//       }
//     }
//   }
//   public async clear(): Promise<void> {
//     let next = this.firstBucketAddress;
//     while (next !== 0) {
//       const buf = await this.fbf.read(next + this.bucketNextOffset, 8);
//       await this.fbf.free(next, this.bucketSize);
//       next = buf.readDoubleLE();
//     }
//     this.firstBucketAddress = 0;
//   }

//   /* c8 ignore start debug */
//   public async printDiagram() {
//     // State of the list, unwound.
//     const la: VirtualAddress[] = [];
//     const ll: [VirtualAddress, VirtualAddress][] = [];
//     const llu: [VirtualAddress, VirtualAddress][] = [];
//     let next = this.firstBucketAddress;
//     process.stdout.write('  ');
//     // Pad
//     let p1: string, p2: string, p3: string, p4: string;
//     if (this.elementsPerBucket < 9) {
//       p1 = ' '.repeat(Math.floor((9 - this.elementsPerBucket) / 2));
//       p2 = ' '.repeat(Math.ceil((9 - this.elementsPerBucket) / 2));
//       p3 = '';
//       p4 = '';
//     } else {
//       p1 = '';
//       p2 = '';
//       p3 = ' '.repeat(Math.floor((this.elementsPerBucket - 9) / 2));
//       p4 = ' '.repeat(Math.ceil((this.elementsPerBucket - 9) / 2));
//     }
//     while (next !== 0) {
//       la.push(next);
//       const buf = await this.fbf.read(next + this.bucketContentLength, this.bucketOverheadLength);
//       const prev = buf.readDoubleLE(this.bucketPrevOffset);
//       next = buf.readDoubleLE(this.bucketNextOffset);
//       const prevU = buf.readDoubleLE(this.bucketPrevUnfullOffset);
//       const nextU = buf.readDoubleLE(this.bucketNextUnfullOffset);
//       let count = buf.readUInt32LE(this.bucketCountOffset);
//       ll.push([prev, next]);
//       llu.push([prevU, nextU]);
//       process.stdout.write('|' + p1);
//       for (let i = 0; i < this.elementsPerBucket; i++) {
//         const o = buf[this.bucketFullListOffset + i];
//         if (o === 1) process.stdout.write('\x1b[40m \x1b[0m');
//         else process.stdout.write('.');
//         if (o === 1) count--;
//       }
//       if (count !== 0) process.stdout.write(`\x1b[31mCount d ${count}\x1b[0m`);
//       if (la.indexOf(next) !== -1) {
//         process.stdout.write('\x1b[31m!LOOP\x1b[0m');
//         break;
//       }
//       process.stdout.write(p2);
//     }
//     const firstUi = la.indexOf(this.firstUnfullBucket);
//     process.stdout.write(`|\n\x1b[36m${this.firstUnfullBucket === 0 ? '-' : firstUi === -1 ? '?' : firstUi} `);
//     for (let i = 0; i < la.length; i++) {
//       const [prev, next] = ll[i];
//       const [prevU, nextU] = llu[i];
//       const previ = la.indexOf(prev);
//       const nexti = la.indexOf(next);
//       const prevUi = la.indexOf(prevU);
//       const nextUi = la.indexOf(nextU);
//       process.stdout.write(
//         `|${p3}${prevU === 0 ? '-' : prevUi === -1 ? '?' : prevUi} ${prev === 0 ? '-' : previ === -1 ? '?' : previ} ${i} ${next === 0 ? '-' : nexti === -1 ? '?' : nexti} ${nextU === 0 ? '-' : nextUi === -1 ? '?' : nextUi}${p4}`,
//       );
//     }
//     process.stdout.write('|\x1b[0m\n');
//   }
//   /* c8 ignore end */
// }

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
  public getElementSize() {
    return this.elementSize;
  }
}
