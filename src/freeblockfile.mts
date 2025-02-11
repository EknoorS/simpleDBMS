// @author Vladislav Morozov
// @date 2024-12-7

import type { ByteString } from './bytestring.mjs';
import type { File } from './file.mjs';
import { lockAcquire, lockRelease, type AsyncLock } from './utils.mjs';

// mock implementation
export const BLOCK_SIZE = 4096;

export type VirtualAddress = number;
const OFFSET_MASK = (BLOCK_SIZE - 1) >>> 0;
/* c8 ignore next unreachable */
if (OFFSET_MASK + 1 !== BLOCK_SIZE) throw new Error(`Arithmetic error: 32bit overflow!!!`);
function decomposeAddress(address: number): [blockId: number, offset: number] {
  const offset = address & OFFSET_MASK;
  const blockId = (address - offset) / BLOCK_SIZE;
  return [blockId, offset];
}
/**
 * All writing methods must be awaited, reading cannot run in parallel with writing.
 */
export type BlockFile = InMemoryBlockFileMock | PageTableFile;

type MockPhysicalAddress = { blockId: number; offset: number };
export class InMemoryBlockFileMock {
  public debug = 0;
  private file: (Buffer | null)[] = [Buffer.alloc(BLOCK_SIZE)];
  private realFile: File | undefined;
  /**
   * Open the file.
   */
  public static async open(file: File): Promise<InMemoryBlockFileMock> {
    const imf = new InMemoryBlockFileMock();
    imf.realFile = file;
    const size = Math.ceil((await file.stat()).size / BLOCK_SIZE) * BLOCK_SIZE;
    if (!size) return imf;
    await file.truncate(size);
    for (let i = 0; i * BLOCK_SIZE < size; i++) {
      imf.file[i] = Buffer.alloc(BLOCK_SIZE);
      await file.read(imf.file[i]!, i * BLOCK_SIZE);
    }
    return imf;
  }

  private translate(address: VirtualAddress): MockPhysicalAddress {
    const [blockId, offset] = decomposeAddress(address);
    return { blockId: blockId, offset: offset } as MockPhysicalAddress;
  }

  private validate(address: VirtualAddress) {
    if (address >= this.file.length * BLOCK_SIZE || address < 0) throw new Error(`Invalid address @${address}`);
  }

  /**
   * Returns the block at address, or a continuous chunk from address with specified length, which must be in one block. 0 block always exists.
   * It is not allowed to read after free.
   */
  public async read(address: VirtualAddress, length?: number): Promise<ByteString> {
    this.validate(address);
    const start = this.translate(address);
    if (!length && start.offset !== 0)
      throw new Error(`Attempted to read whole block @${address} with non-zero offset ${start.offset}`);
    if (!length) length = BLOCK_SIZE;
    const endInclusive = this.translate(address + length - 1);
    if (start.blockId === endInclusive.blockId) {
      const block = this.file[start.blockId];
      if (block === null) throw new Error(`Accessed block @${address} after free`);
      return Promise.resolve(block.subarray(start.offset, endInclusive.offset + 1) as ByteString);
    } else throw new Error(`Unimplemented @${address} + ${length}`);
  }

  private async _free(blockId: number): Promise<void> {
    if (this.file[blockId] === null) throw new Error(`Freed block @${blockId} after free`);
    this.file[blockId] = null;
    return Promise.resolve();
  }

  /**
   * Frees the block. Must be called whenever a block will never be accessed again.
   */
  public async free(address: VirtualAddress, length?: number): Promise<void> {
    this.validate(address);
    if (length && length > BLOCK_SIZE) throw new Error('Unimplemented');
    const start = this.translate(address);
    if (start.offset) throw new Error(`Non-zero offset on free. Can only free whole blocks!`);
    if (start.blockId === 0) throw new Error('Cannot free block 0');
    await this._free(start.blockId);
  }

  /**
   * Allocate a new block or enough consecutive blocks to fit length bytes.
   */
  public async alloc(length?: number): Promise<VirtualAddress> {
    if (length && length > BLOCK_SIZE) throw new Error('Unimplemented');
    const block = Buffer.alloc(BLOCK_SIZE);
    const address = (this.file.push(block) - 1) * BLOCK_SIZE;
    return Promise.resolve(address);
  }

  /**
   * Writes the buffer into an address. Writes the whole buffer by default.
   * May allocate without changing virtual address if needed.
   */
  public async write(
    address: VirtualAddress,
    buffer: ByteString,
    startInBuffer: number = 0,
    lengthToWrite: number = buffer.length - startInBuffer,
  ): Promise<void> {
    this.validate(address);
    const start = this.translate(address);
    const endInclusive = this.translate(address + lengthToWrite - 1);
    if (start.blockId === endInclusive.blockId) {
      const block = this.file[start.blockId];
      if (block === null) throw new Error(`Write to block @${address} after free`);
      buffer.copy(block, start.offset, startInBuffer, startInBuffer + lengthToWrite);
    } else throw new Error(`Unimplemented`);
    return Promise.resolve();
  }

  /**
   * Apply all changes made to the file since previous commit.
   */
  public async commit(): Promise<void> {
    await this.realFile?.writev(
      this.file.map((b) => (b === null ? Buffer.alloc(BLOCK_SIZE) : b)),
      0,
    );
  }

  /* c8 ignore next 4 debug */
  public async printDiagram(action: string) {
    console.log(`${action}: Length: ${this.file.length} blocks`);
    return Promise.resolve();
  }
}

type PhysicalBlockId = number;
type NumberOfBytes = number;
const PTE_VALID_MASK = 0b1;
const PTE_FULL_MASK = 0b10;
/*
 * Debug modes:
 * 0 - off
 * 1 - log calls
 * 2 - log calls + high-level internals
 * 3 - log all internals
 * -1 - print out a diagram of internal state after opening and after commit
 * -2 - print a list of physical blocks before and after commit
 */
/**
 * Public: constructor.open, read, write, alloc, free, commit; (debug, printDiagram)
 *
 * Page tables.
 * Virtual address : | 11 bits: it's a float, you only get 53 | 5 ignored | 9 page | 9 page | 9 page | 9 page | 12 offset |
 * In total: 281 TB VA space + 0.4% physical for the pages
 *
 * PTE flags: | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | full | valid |
 * full - there is no free virtual address accessible from that part of the page table
 *
 * Each 512 physical blocks, there is a backref block which stores virtual addresses of physical blocks / pages and random data for free blocks.
 */
export class PageTableFile {
  public debug = 0;
  /**
   * RW cache of page table blocks, as constantly updating them in the file is inefficient.
   */
  private vtCache = new Map<PhysicalBlockId, [Buffer, dirty: boolean]>();
  /**
   * RW cache of backref blocks, as constantly updating them is very inefficient.
   */
  private brCache = new Map<PhysicalBlockId, [Buffer, dirty: boolean]>();
  //private oldRoot: number | undefined; - May be needed to compute if something is writable if not using the set.
  private root: PhysicalBlockId;
  private writable = new Set<PhysicalBlockId>(); // Blocks that were allocated after last commit
  private freewritable = new Set<PhysicalBlockId>(); // Blocks that are also free in the last commit
  private freereadonly = new Set<PhysicalBlockId>(); // Blocks that are not free in the last commit
  private fileSize: NumberOfBytes; // What the file size should be if commited now (generating freelist changes this, so not really)
  private realFileSize: NumberOfBytes; // Only call stat() once, then keep track ourselves. Trimming the file up will be done in increments of 2MB to save on calls
  private realFile: File;

  private writeLock: AsyncLock = [];
  private multiuserReadLock: Promise<void> = Promise.resolve();
  private nUsersReadLock: number = 0;

  private BLOCK_SIZE: NumberOfBytes;
  private OFFSET_MASK: number;
  private ENTRIES_PER_PAGE: number;
  private PAD: number;
  private PAMASK: number;
  private MAX_BLOCK_CACHE_SIZE: number;

  private constructor(
    realFile: File,
    root: PhysicalBlockId,
    fileSize: NumberOfBytes,
    realFileSize: NumberOfBytes,
    writable: Set<PhysicalBlockId>,
    freewritable: Set<PhysicalBlockId>,
    freereadonly: Set<PhysicalBlockId>,
    debug: number = 0,
    BLOCK_SIZEow: NumberOfBytes = BLOCK_SIZE,
    MAX_VTCACHE_SIZE: number,
  ) {
    this.realFile = realFile;
    this.debug = debug;
    this.realFile = realFile;
    this.root = root;
    this.fileSize = fileSize;
    this.realFileSize = realFileSize;
    this.writable = writable;
    this.freereadonly = freereadonly;
    this.freewritable = freewritable;

    this.BLOCK_SIZE = BLOCK_SIZEow;
    this.OFFSET_MASK = BLOCK_SIZEow - 1;
    this.ENTRIES_PER_PAGE = BLOCK_SIZEow / 8;
    this.PAD = BLOCK_SIZEow / 8;
    this.PAMASK = BLOCK_SIZEow / 8 - 1;
    this.MAX_BLOCK_CACHE_SIZE = MAX_VTCACHE_SIZE;
  }

  /**
   * Open the file.
   */
  public static async open(
    file: File,
    debug: number = 0,
    BLOCK_SIZEoverwriteInBytes: number = BLOCK_SIZE,
    MAX_VTCACHE_SIZE = 255,
    silently = false,
  ): Promise<PageTableFile> {
    if (BLOCK_SIZEoverwriteInBytes & (BLOCK_SIZEoverwriteInBytes - 1) || BLOCK_SIZEoverwriteInBytes < 32)
      throw new Error('BLOCK_SIZEow must be a power of two greater than 16');
    /* c8 ignore next debug */
    if (debug > 0) console.log('\nOpening...');
    let fSize: NumberOfBytes = BLOCK_SIZEoverwriteInBytes * 2, // zero block + backref block
      root: PhysicalBlockId = 0,
      freewritable = new Set<PhysicalBlockId>(),
      freereadonly = new Set<PhysicalBlockId>();
    const writable = new Set<PhysicalBlockId>();
    const size = (await file.stat()).size;
    if (size % BLOCK_SIZEoverwriteInBytes)
      throw new Error(
        `Invalid file size, must be a multiple of ${BLOCK_SIZEoverwriteInBytes}, but got ${size % BLOCK_SIZEoverwriteInBytes} extra bytes`,
      );
    let shouldInit = false;
    if (size) {
      const buf0 = Buffer.allocUnsafe(24);
      await file.read(buf0, 0);
      const rootPA = buf0.readDoubleLE(0);
      fSize = buf0.readDoubleLE(8);
      if (fSize > size) throw new Error(`${fSize - size} bytes lost!!!`);
      else if (!silently && fSize < size)
        /* c8 ignore next silent */
        console.error(`${size - fSize} extra bytes found. The database was not saved correctly.`);
      const freePtr = buf0.readDoubleLE(16);
      [freewritable, freereadonly] = await this.readFreeList(
        file,
        freePtr,
        BLOCK_SIZEoverwriteInBytes,
        BLOCK_SIZEoverwriteInBytes / 8,
      );
      if (!rootPA) {
        /* c8 ignore next silent */
        if (!silently) console.error('File is not a database. Overwriting...');
        shouldInit = true;
        fSize = BLOCK_SIZEoverwriteInBytes * 2;
      }
      if (rootPA % BLOCK_SIZEoverwriteInBytes)
        throw new Error(`Invalid initial block offset. Is this a database file?`);
      root = rootPA / BLOCK_SIZEoverwriteInBytes;
      //ptf.oldRoot = ptf.root;
    } else shouldInit = true;
    const ptf = new PageTableFile(
      file,
      root,
      fSize,
      size,
      writable,
      freewritable,
      freereadonly,
      debug,
      BLOCK_SIZEoverwriteInBytes,
      MAX_VTCACHE_SIZE,
    );
    if (shouldInit) {
      await ptf.alloc(undefined, false, 0); // alloc the zero-block
    }
    /* c8 ignore next debug */
    if (debug > 0) console.log(`Opened ${root}`);
    /* c8 ignore next debug */
    if (debug === -1) await ptf.printDiagram('Opened');
    return ptf;
  }

  private decomposeAddress(address: NumberOfBytes): [blockId: number, offset: NumberOfBytes] {
    const offset = address & this.OFFSET_MASK; // inlined in getPTE
    const blockId = (address - offset) / this.BLOCK_SIZE;
    return [blockId, offset];
  }

  // These functions make it so that multiple functions can aquire the same mutex of the write lock, then all run in 'parallel', then release the mutex.
  // Something like C++ smart pointers
  private acquireReadLockMultiuser(): Promise<void> {
    if (this.nUsersReadLock === 0) {
      this.multiuserReadLock = lockAcquire(this.writeLock);
    }
    this.nUsersReadLock++;
    return this.multiuserReadLock;
  }

  private releaseReadLockMultiuser(): void {
    /* c8 ignore next unreachable */
    if (this.nUsersReadLock === 0) throw new Error('Overreleased');
    this.nUsersReadLock--;
    if (this.nUsersReadLock === 0) lockRelease(this.writeLock);
  }

  /**
   * ! Cannot only use the result before next call to getPTCached !
   */
  private async getPTCached(pBlockId: PhysicalBlockId): Promise<[Buffer, dirty: boolean]> {
    if (this.vtCache.size >= this.MAX_BLOCK_CACHE_SIZE) {
      await this.flushPTCache();
      this.vtCache.clear();
    }
    let ptCached = this.vtCache.get(pBlockId);
    if (ptCached === undefined) {
      const buf = Buffer.allocUnsafeSlow(this.BLOCK_SIZE);
      await this.realFile.read(buf, pBlockId * this.BLOCK_SIZE);
      ptCached = [buf, false];
      this.vtCache.set(pBlockId, ptCached);
    }
    return ptCached;
  }

  private flushPTCache() {
    const promises: Promise<void>[] = [];
    for (const [pBlockId, ptCached] of this.vtCache.entries()) {
      if (ptCached[1]) {
        promises.push(this.realFile.write(ptCached[0], pBlockId * this.BLOCK_SIZE));
        ptCached[1] = false;
      }
    }
    return Promise.all(promises);
  }

  private async getBrCached(
    neighbouringBlockId: PhysicalBlockId,
  ): Promise<[[Buffer, dirty: boolean], nIdOffsetBytes: number]> {
    if (this.brCache.size > this.MAX_BLOCK_CACHE_SIZE) {
      await this.flushBrCache();
      this.brCache.clear();
    }
    const offsetInEntries = neighbouringBlockId % this.ENTRIES_PER_PAGE;
    const backrefPBlockId = neighbouringBlockId - offsetInEntries + 1;
    let brCached = this.brCache.get(backrefPBlockId);
    if (brCached === undefined) {
      const buf = Buffer.allocUnsafeSlow(this.BLOCK_SIZE);
      await this.realFile.read(buf, backrefPBlockId * this.BLOCK_SIZE);
      brCached = [buf, false];
      this.brCache.set(backrefPBlockId, brCached);
    }
    return [brCached, offsetInEntries * 8];
  }

  private flushBrCache() {
    const promises: Promise<void>[] = [];
    for (const [pBlockId, brCached] of this.brCache.entries()) {
      if (brCached[1]) {
        promises.push(this.realFile.write(brCached[0], pBlockId * this.BLOCK_SIZE));
        brCached[1] = false;
      }
    }
    return Promise.all(promises);
  }

  /**
   * Normally all operations don't write to the file system to improve average speed.
   * This makes the performance of the unlucky operations that happen to finish filling the cache slow.
   * To avoid unexpectedly slow operations, call flush when there is free time.
   */
  public async flush() {
    await this.acquireReadLockMultiuser(); // Can technically run in 'parallel' with read or flush
    const p1 = this.flushPTCache().then();
    await this.flushBrCache();
    await p1;
    this.releaseReadLockMultiuser();
  }

  /**
   * Invalidates vtCache
   */
  private async duplicateForWriting(
    pBlockId: PhysicalBlockId,
    vAddress: number,
    isAPage = false,
    pBlockIdWillNotBeAccessed = false,
  ): Promise<PhysicalBlockId> {
    const pBlockId2 = await this.allocPhysicalBlock(vAddress, false);
    if (isAPage) {
      // Do the page cache keeping
      let pBlock: Buffer = (await this.getPTCached(pBlockId))[0];
      if (!pBlockIdWillNotBeAccessed) pBlock = Buffer.from(pBlock); // If we won't use the old page in future, no need to duplicate to fix inconsistency
      this.vtCache.set(pBlockId2, [pBlock, true]);
    } else {
      const buf = Buffer.allocUnsafe(this.BLOCK_SIZE);
      await this.realFile.read(buf, pBlockId * this.BLOCK_SIZE);
      await this.realFile.write(buf, pBlockId2 * this.BLOCK_SIZE);
    }
    this._free(pBlockId);
    /* c8 ignore next debug */
    if (this.debug > 1) console.log(`  Duped ${pBlockId} -> ${pBlockId2}`);
    return pBlockId2;
  }

  private updatePTE(
    parentPageCached: [Buffer, dirty: boolean],
    parentPagePBlockId: PhysicalBlockId,
    parentPageA: number,
    newPTE: number,
  ): void {
    const oldPTE = this.getPTE(parentPageCached, parentPageA);
    /* c8 ignore next unreachable */
    if (!this.writable.has(parentPagePBlockId)) throw new Error(`Parent page ${parentPagePBlockId} not writable.`);
    /* c8 ignore next unreachable */
    if (!this.vtCache.has(parentPagePBlockId)) throw new Error(`Parent page ${parentPagePBlockId} out of sync.`);
    parentPageCached[0].writeDoubleLE(newPTE, parentPageA * 8);
    parentPageCached[1] = true;
    /* c8 ignore next 4 debug */
    if (this.debug > 1)
      console.log(
        `    Updated ${parentPagePBlockId}:${parentPageA} to ${JSON.stringify(this.getPTE(parentPageCached, parentPageA))} (was ${JSON.stringify(oldPTE)})`,
      );
  }

  /**
   * Invalidates vtCache
   */
  private async ensurePageWritable(
    parentPageCached: [Buffer, dirty: boolean],
    parentPagePBlockId: PhysicalBlockId,
    parentPageA: number,
    pagePBlockId: PhysicalBlockId,
    vAddress: number,
    forceCloneAndDestroy = false,
  ): Promise<PhysicalBlockId> {
    if (forceCloneAndDestroy || !this.writable.has(pagePBlockId)) {
      const pte = this.getPTE(parentPageCached, parentPageA);
      pagePBlockId = await this.duplicateForWriting(pagePBlockId, vAddress, true, forceCloneAndDestroy);
      parentPageCached = await this.getPTCached(parentPagePBlockId); // vtCache invalidated
      this.updatePTE(
        parentPageCached,
        parentPagePBlockId,
        parentPageA,
        pagePBlockId * this.BLOCK_SIZE + PTE_VALID_MASK + (pte.full ? PTE_FULL_MASK : 0),
      );
    }
    return pagePBlockId;
  }

  private getPTE(pBlock: [Buffer, dirty: boolean], pA: number) {
    const pte = pBlock[0].readDoubleLE(pA * 8);
    const offset = pte & this.OFFSET_MASK; // inline to avoid creating and destroying an array
    const pBlockId = (pte - offset) / this.BLOCK_SIZE;
    const valid = Boolean(offset & PTE_VALID_MASK);
    const full = Boolean(offset & PTE_FULL_MASK);
    return { pBlockId: pBlockId, valid: valid, full: full };
  }

  private decomposeVBlockId(vBlockId: number) {
    const p3A = vBlockId & this.PAMASK;
    let rest = (vBlockId - p3A) / this.PAD;
    const p2A = rest & this.PAMASK;
    rest = (rest - p2A) / this.PAD;
    const p1A = rest & this.PAMASK;
    rest = (rest - p1A) / this.PAD;
    const p0A = rest & this.PAMASK;
    return [p0A, p1A, p2A, p3A];
  }

  /**
   * Returns the block at address, or a continuous chunk from address with specified length, which must be in one block. 0 block always exists.
   * It is not allowed to read after free.
   */
  public async read(address: VirtualAddress, lengthInBytes?: number): Promise<ByteString> {
    const [vBlockId, offset] = this.decomposeAddress(address);
    if (lengthInBytes && lengthInBytes + offset > this.BLOCK_SIZE) throw new Error(`Unimplemented`);
    if (!lengthInBytes && offset !== 0)
      throw new Error(`Attempted to read whole block @${address} with non-zero offset ${offset}`);
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);

    await this.acquireReadLockMultiuser(); // reads can run in parallel because they don't change the file

    const p0BlockId = this.root;

    const page0 = await this.getPTCached(p0BlockId);
    const pte0 = this.getPTE(page0, p0A);
    if (!pte0.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);

    const p1BlockId = pte0.pBlockId;
    const page1 = await this.getPTCached(p1BlockId);
    const pte1 = this.getPTE(page1, p1A);
    if (!pte1.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);

    const p2BlockId = pte1.pBlockId;
    const page2 = await this.getPTCached(p2BlockId);
    const pte2 = this.getPTE(page2, p2A);
    if (!pte2.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);

    const p3BlockId = pte2.pBlockId;
    const page3 = await this.getPTCached(p3BlockId);
    const pte3 = this.getPTE(page3, p3A);
    if (!pte3.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);

    this.releaseReadLockMultiuser(); // The problematic getPTCached will not be called anymore

    const pBlockId = pte3.pBlockId;
    const pAddress = pBlockId * this.BLOCK_SIZE + offset;
    if (!lengthInBytes) lengthInBytes = this.BLOCK_SIZE;
    const buf = Buffer.allocUnsafe(lengthInBytes);
    await this.realFile.read(buf, pAddress);
    /* c8 ignore next debug */
    if (this.debug > 0) console.log(`Read ${address} (~${vBlockId} -> ${pBlockId}): ${buf.toString('ascii', 0, 30)}`);
    return buf as ByteString;
  }

  private _free(pBlockId: PhysicalBlockId): void {
    if (this.writable.has(pBlockId)) {
      // If this is the last block, can just trim the file down. And also check how far the file can be trimmed in a loop.
      if (
        (pBlockId + 1) * this.BLOCK_SIZE === this.fileSize ||
        ((pBlockId + 2) * this.BLOCK_SIZE === this.fileSize && pBlockId % this.ENTRIES_PER_PAGE === 0) // can discard a backref block
      ) {
        this.brCache.delete(pBlockId + 1);
        this.fileSize = pBlockId * this.BLOCK_SIZE;
        let npBlockId = pBlockId - 1;
        while (
          this.freewritable.has(npBlockId) ||
          (npBlockId % this.ENTRIES_PER_PAGE === 1 && this.freewritable.has(npBlockId - 1)) // can discard a backref block
        ) {
          this.brCache.delete(npBlockId); // actually a backref block in 1/512 cases
          this.freewritable.delete(npBlockId);
          this.fileSize = npBlockId * this.BLOCK_SIZE;
          npBlockId--;
        }
      } else this.freewritable.add(pBlockId);
      this.writable.delete(pBlockId);
      this.vtCache.delete(pBlockId);
    } else this.freereadonly.add(pBlockId);
    /* c8 ignore next debug */
    if (this.debug > 2) console.log(`    Freed ${pBlockId}`);
  }

  private countPTEs(page: [Buffer, dirty: boolean]) {
    const buf = page[0];
    let count = 0;
    for (let i = 0; i < this.ENTRIES_PER_PAGE; i++) {
      if (buf.readDoubleLE(i * 8) & PTE_VALID_MASK) count++;
    }
    return count;
  }

  private countFullPTEs(page: [Buffer, dirty: boolean]) {
    const buf = page[0];
    let count = 0;
    for (let i = 0; i < this.ENTRIES_PER_PAGE; i++) {
      if (buf.readDoubleLE(i * 8) & PTE_FULL_MASK) count++;
    }
    return count;
  }

  /**
   * Frees the block. Must be called whenever a block will never be accessed again.
   */
  public async free(address: VirtualAddress, lengthInBytes?: number): Promise<void> {
    const [vBlockId, offset] = this.decomposeAddress(address);
    if (lengthInBytes && lengthInBytes > this.BLOCK_SIZE) throw new Error('Unimplemented');
    if (offset) throw new Error(`Attempted to free @${address} with non-zero offset ${address & OFFSET_MASK}`);
    if (vBlockId === 0) throw new Error('Cannot free the 0th block');
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);

    await lockAcquire(this.writeLock);

    let p0BlockId = this.root;

    let page0 = await this.getPTCached(p0BlockId);
    const count0 = this.countPTEs(page0);
    const pte0 = this.getPTE(page0, p0A);
    if (!pte0.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);

    let p1BlockId = pte0.pBlockId;
    let page1 = await this.getPTCached(p1BlockId);
    const count1 = this.countPTEs(page1);
    const pte1 = this.getPTE(page1, p1A);
    if (!pte1.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);

    let p2BlockId = pte1.pBlockId;
    let page2 = await this.getPTCached(p2BlockId);
    const count2 = this.countPTEs(page2);
    const pte2 = this.getPTE(page2, p2A);
    if (!pte2.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);

    let p3BlockId = pte2.pBlockId;
    let page3 = await this.getPTCached(p3BlockId);
    const count3 = this.countPTEs(page3);
    const pte3 = this.getPTE(page3, p3A);
    if (!pte3.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);

    const pBlockId = pte3.pBlockId;
    this._free(pBlockId);
    // Actually update the page table
    /* c8 ignore next unreachable */
    if (count0 + count1 + count2 + count3 === 4) throw new Error('Somehow managed to free everything');
    else {
      // Ensure root writable
      if (!this.writable.has(p0BlockId)) {
        p0BlockId = await this.duplicateForWriting(p0BlockId, address, true);
        this.root = p0BlockId;
      }
      page0 = await this.getPTCached(p0BlockId);
      if (count1 + count2 + count3 === 3) {
        // Page 1 has to be removed
        this.updatePTE(page0, p0BlockId, p0A, 0);
        this._free(p1BlockId);
        this._free(p2BlockId);
        this._free(p3BlockId);
      } else {
        p1BlockId = await this.ensurePageWritable(page0, p0BlockId, p0A, p1BlockId, address);
        if (pte0.full) {
          page0 = await this.getPTCached(p0BlockId);
          this.updatePTE(page0, p0BlockId, p0A, p1BlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
        }
        page1 = await this.getPTCached(p1BlockId);
        if (count2 + count3 === 2) {
          // Page 2 has to be removed
          this.updatePTE(page1, p1BlockId, p1A, 0);
          this._free(p2BlockId);
          this._free(p3BlockId);
        } else {
          p2BlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, p2BlockId, address);
          if (pte1.full) {
            page1 = await this.getPTCached(p1BlockId);
            this.updatePTE(page1, p1BlockId, p1A, p2BlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
          }
          page2 = await this.getPTCached(p2BlockId);
          if (count3 === 1) {
            // Page 3 has to be removed
            this.updatePTE(page2, p2BlockId, p2A, 0);
            this._free(p3BlockId);
          } else {
            p3BlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, p3BlockId, address);
            if (pte2.full) {
              page2 = await this.getPTCached(p2BlockId);
              this.updatePTE(page2, p2BlockId, p2A, p3BlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
            }
            page3 = await this.getPTCached(p3BlockId);
            // Only the block was removed
            this.updatePTE(page3, p3BlockId, p3A, 0);
          }
        }
      }
    }

    lockRelease(this.writeLock);

    /* c8 ignore next debug */
    if (this.debug > 0) console.log(`Freed ~${vBlockId} -> ${pBlockId}`);
  }

  private async allocPTBlock(vAddress: number) {
    const buf = Buffer.alloc(this.BLOCK_SIZE);
    const pBlockId = await this.allocPhysicalBlock(vAddress, false, buf);
    this.vtCache.set(pBlockId, [buf, true]);
    return pBlockId;
  }

  private async allocPhysicalBlock(vAddress: number, fill = true, buf?: Buffer) {
    let fromFree = false;
    let pAddress: number;
    let pBlockId: number;
    if (this.freewritable.size > 0) {
      fromFree = true;
      [pBlockId] = this.freewritable;
      this.freewritable.delete(pBlockId);
      pAddress = pBlockId * this.BLOCK_SIZE;
    } else {
      const size = this.fileSize;
      pAddress = size;
      pBlockId = pAddress / this.BLOCK_SIZE;
      let extraSize = this.BLOCK_SIZE;
      // new backref block
      if (pBlockId % this.ENTRIES_PER_PAGE === 0) {
        extraSize = 2 * this.BLOCK_SIZE;
        this.brCache.set(pBlockId + 1, [Buffer.alloc(this.BLOCK_SIZE), true]);
      }
      this.fileSize = size + extraSize;
      if (this.fileSize > this.realFileSize) {
        this.realFileSize = this.fileSize + 512 * this.BLOCK_SIZE; // Get some extra space to truncate less often
        await this.realFile.truncate(this.realFileSize);
      }
    }
    if (fill || buf) await this.realFile.write(buf ?? Buffer.alloc(this.BLOCK_SIZE), pAddress);
    this.writable.add(pBlockId);

    // Make backref
    const [brCached, brOffset] = await this.getBrCached(pBlockId);
    brCached[0].writeDoubleLE(vAddress, brOffset); //TODO virtual address
    brCached[1] = true; // schedule write to disk

    /* c8 ignore next debug */
    if (this.debug > 2) console.log(`    Allocated ${pBlockId} (${fromFree ? 'reused' : 'new'})`);
    return pBlockId;
  }

  private async findPTSlotRec(
    page: Buffer,
    lengthInBlocks = 1,
    depth = 0,
    mustStart = false,
  ): Promise<[number, number]> {
    let nFound = 0;
    let vBlockIdPart = -1;
    const maxBlocksPerEntry = this.ENTRIES_PER_PAGE ** (3 - depth);
    const pad = this.PAD ** (3 - depth);
    for (let pA = 0; pA < this.ENTRIES_PER_PAGE; pA++) {
      const pte = page.readDoubleLE(pA * 8);
      const [nppBlockId, flags] = this.decomposeAddress(pte);
      if (flags & PTE_FULL_MASK) {
        // block full => reset counting
        if (mustStart) return [0, nFound];
        nFound = 0;
        vBlockIdPart = -1;
      } else if (!(flags & PTE_VALID_MASK)) {
        // block free => count it in
        if (nFound === 0) vBlockIdPart = pA * pad;
        nFound = Math.min(nFound + maxBlocksPerEntry, lengthInBlocks);
      } else {
        // partial block => see what we can do with it
        if (depth === 3)
          throw new Error(
            `Bottom-level blocks cannot be partially full. ${JSON.stringify(this.getPTE([page, false], pA))}`,
          );
        let cannotFinish = nFound + maxBlocksPerEntry - 1 < lengthInBlocks;
        if (nFound === 0) cannotFinish = true; // nothing to finish

        const npBlock = await this.getPTCached(nppBlockId);
        // first check if can complete the sequence in this block
        if (!cannotFinish) {
          const [_, nFound2] = await this.findPTSlotRec(npBlock[0], lengthInBlocks - nFound, depth + 1, true);
          nFound += nFound2;
          if (nFound < lengthInBlocks) {
            cannotFinish = true;
          }
        }
        // start a new count from here
        if (cannotFinish) {
          if (mustStart) return [0, nFound];
          const [vBlockIdPart2, nFound2] = await this.findPTSlotRec(npBlock[0], lengthInBlocks, depth + 1);
          nFound = nFound2;
          vBlockIdPart = vBlockIdPart2 + pA * pad;
        }
      }
      if (nFound === lengthInBlocks) break;
      if (nFound > lengthInBlocks) throw new Error();
    }
    if (depth === 0 && nFound !== lengthInBlocks) throw new Error('Did not find a slot for the multiblock allocation.');
    return [vBlockIdPart, nFound];
  }

  /**
   * Allocate a new block or enough consecutive blocks to fit length bytes.
   * If vAddress is given, it must be free.
   */
  public async alloc(
    lengthinBytes?: number,
    skipFillingWithZeros = false,
    vAddress?: VirtualAddress,
  ): Promise<VirtualAddress> {
    if (vAddress && vAddress % this.BLOCK_SIZE !== 0)
      throw new Error(`Tried allocating at non-zero offset ${vAddress % this.BLOCK_SIZE}`);
    const lengthInBlocks = lengthinBytes ? Math.ceil(lengthinBytes / this.BLOCK_SIZE) : 1;

    await lockAcquire(this.writeLock);

    if (this.root === 0) this.root = await this.allocPTBlock(0);
    const p0Block = await this.getPTCached(this.root);
    const vBlockId = vAddress ? vAddress / this.BLOCK_SIZE : (await this.findPTSlotRec(p0Block[0], lengthInBlocks))[0];
    const address = vBlockId * this.BLOCK_SIZE;

    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    let toAdd = lengthInBlocks;
    let p0BlockId = this.root;
    if (!this.writable.has(p0BlockId)) {
      p0BlockId = await this.duplicateForWriting(p0BlockId, address, true);
      this.root = p0BlockId;
    }

    const page0 = await this.getPTCached(p0BlockId);
    for (let p0i = p0A; p0i < this.ENTRIES_PER_PAGE && toAdd; p0i++) {
      const pte0 = this.getPTE(page0, p0i);
      if (!pte0.valid) {
        pte0.pBlockId = await this.allocPTBlock(address);
        this.updatePTE(page0, p0BlockId, p0i, pte0.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
      } else pte0.pBlockId = await this.ensurePageWritable(page0, p0BlockId, p0i, pte0.pBlockId, address);

      const p1BlockId = pte0.pBlockId;
      const page1 = await this.getPTCached(p1BlockId);
      let page1full = this.countFullPTEs(page1);
      for (let p1i = p0i === p0A ? p1A : 0; p1i < this.ENTRIES_PER_PAGE && toAdd; p1i++) {
        const pte1 = this.getPTE(page1, p1i);
        if (!pte1.valid) {
          pte1.pBlockId = await this.allocPTBlock(address);
          this.updatePTE(page1, p1BlockId, p1i, pte1.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
        } else pte1.pBlockId = await this.ensurePageWritable(page1, p1BlockId, p1i, pte1.pBlockId, address);

        const p2BlockId = pte1.pBlockId;
        const page2 = await this.getPTCached(p2BlockId);
        let page2full = this.countFullPTEs(page2);
        for (let p2i = p0i === p0A && p1i === p1A ? p2A : 0; p2i < this.ENTRIES_PER_PAGE && toAdd; p2i++) {
          const pte2 = this.getPTE(page2, p2i);
          if (!pte2.valid) {
            pte2.pBlockId = await this.allocPTBlock(address);
            this.updatePTE(page2, p2BlockId, p2i, pte2.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
          } else pte2.pBlockId = await this.ensurePageWritable(page2, p2BlockId, p2i, pte2.pBlockId, address);

          const p3BlockId = pte2.pBlockId;
          const page3 = await this.getPTCached(p3BlockId);
          let page3full = this.countFullPTEs(page3);
          for (
            let p3i = p0i === p0A && p1i === p1A && p2i === p2A ? p3A : 0;
            p3i < this.ENTRIES_PER_PAGE && toAdd;
            p3i++
          ) {
            const pte3 = this.getPTE(page3, p3i);
            if (pte3.valid)
              throw new Error(
                `Cannot allocate: Page ~${vBlockId + p0i * this.PAD ** 3 + p1i * this.PAD ** 2 + p2i * this.PAD + p3i} -> ${pte3.pBlockId} already in use`,
              );
            pte3.pBlockId = await this.allocPhysicalBlock(address, !skipFillingWithZeros);
            /* c8 ignore next 4 debug */
            if (this.debug > 0)
              console.log(
                `Allocated ~${vBlockId + p0i * this.PAD ** 3 + p1i * this.PAD ** 2 + p2i * this.PAD + p3i} -> ${pte3.pBlockId} ${skipFillingWithZeros ? '(filled with garbage)' : ''}`,
              );
            this.updatePTE(page3, p3BlockId, p3i, pte3.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK + PTE_FULL_MASK);
            page3full++;
            toAdd--;
          }

          if (page3full === this.ENTRIES_PER_PAGE) {
            const page2c = await this.getPTCached(p2BlockId);
            this.updatePTE(page2c, p2BlockId, p2i, p3BlockId * this.BLOCK_SIZE + PTE_VALID_MASK + PTE_FULL_MASK);
            page2full++;
          }
        }

        if (page2full === this.ENTRIES_PER_PAGE) {
          const page1c = await this.getPTCached(p1BlockId);
          this.updatePTE(page1c, p1BlockId, p1i, p2BlockId * this.BLOCK_SIZE + PTE_VALID_MASK + PTE_FULL_MASK);
          page1full++;
        }
      }

      if (page1full === this.ENTRIES_PER_PAGE) {
        const page0c = await this.getPTCached(p0BlockId);
        this.updatePTE(page0c, p0BlockId, p0i, p1BlockId * this.BLOCK_SIZE + PTE_VALID_MASK + PTE_FULL_MASK);
      }
    }

    lockRelease(this.writeLock);

    return address;
  }

  // Moves a pBlock into an empty space before it.
  private async movePBlock(pBlockId: PhysicalBlockId, sideEffects = true): Promise<PhysicalBlockId[]> {
    /* c8 ignore next unreachable */
    if (pBlockId % this.ENTRIES_PER_PAGE === 1) throw new Error('Tried to move a backref block');
    const [brCached, brOffset] = await this.getBrCached(pBlockId);
    const vAddress = brCached[0].readDoubleLE(brOffset);

    const [vBlockId, offset] = this.decomposeAddress(vAddress);
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    const otherBlocksDuplicated: PhysicalBlockId[] = [];
    let p0BlockId = this.root;
    if (pBlockId === p0BlockId) {
      if (sideEffects) {
        p0BlockId = await this.duplicateForWriting(p0BlockId, vAddress, true);
        this.root = p0BlockId;
      }
      /* c8 ignore next debug */
      if (this.debug > 1 && sideEffects) console.log(`  Moved ${pBlockId} --> ${p0BlockId}`);
      return otherBlocksDuplicated;
    }
    if (!this.writable.has(p0BlockId)) {
      otherBlocksDuplicated.push(p0BlockId);
      if (sideEffects) {
        p0BlockId = await this.duplicateForWriting(p0BlockId, vAddress, true);
        this.root = p0BlockId;
      }
    }
    /* c8 ignore next unreachable */
    if (sideEffects && p0BlockId >= pBlockId) throw new Error(`Block for p0 has moved up (${p0BlockId} > ${pBlockId})`);

    const page0 = await this.getPTCached(p0BlockId);
    const pte0 = this.getPTE(page0, p0A);
    /* c8 ignore next 4 unreachable */
    if (!pte0.valid)
      throw new Error(
        `Translation ${pBlockId} -> ${vBlockId} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`,
      );
    if (pBlockId === pte0.pBlockId) {
      if (sideEffects)
        pte0.pBlockId = await this.ensurePageWritable(page0, p0BlockId, p0A, pte0.pBlockId, vAddress, true);
      /* c8 ignore next debug */
      if (this.debug > 1 && sideEffects) console.log(`  Moved ${pBlockId} --> ${pte0.pBlockId}`);
      return otherBlocksDuplicated;
    }
    if (!this.writable.has(pte0.pBlockId)) {
      otherBlocksDuplicated.push(pte0.pBlockId);
      if (sideEffects) pte0.pBlockId = await this.ensurePageWritable(page0, p0BlockId, p0A, pte0.pBlockId, vAddress);
    }

    const p1BlockId = pte0.pBlockId;
    /* c8 ignore next unreachable */
    if (sideEffects && p1BlockId >= pBlockId) throw new Error(`Block for p1 has moved up (${p1BlockId} > ${pBlockId})`);
    const page1 = await this.getPTCached(p1BlockId);
    const pte1 = this.getPTE(page1, p1A);
    /* c8 ignore next 4 unreachable */
    if (!pte1.valid)
      throw new Error(
        `Translation ${pBlockId} -> ${vBlockId} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`,
      );
    if (pBlockId === pte1.pBlockId) {
      if (sideEffects)
        pte1.pBlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, pte1.pBlockId, vAddress, true);
      /* c8 ignore next debug */
      if (this.debug > 1 && sideEffects) console.log(`  Moved ${pBlockId} --> ${pte1.pBlockId}`);
      return otherBlocksDuplicated;
    }
    if (!this.writable.has(pte1.pBlockId)) {
      otherBlocksDuplicated.push(pte1.pBlockId);
      if (sideEffects) pte1.pBlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, pte1.pBlockId, vAddress);
    }

    const p2BlockId = pte1.pBlockId;
    /* c8 ignore next unreachable */
    if (sideEffects && p2BlockId >= pBlockId) throw new Error(`Block for p2 has moved up (${p2BlockId} > ${pBlockId})`);
    const page2 = await this.getPTCached(p2BlockId);
    const pte2 = this.getPTE(page2, p2A);
    /* c8 ignore next 4 unreachable */
    if (!pte2.valid)
      throw new Error(
        `Translation ${pBlockId} -> ${vBlockId} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`,
      );
    if (pBlockId === pte2.pBlockId) {
      if (sideEffects)
        pte2.pBlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, pte2.pBlockId, vAddress, true);
      /* c8 ignore next debug */
      if (this.debug > 1 && sideEffects) console.log(`  Moved ${pBlockId} --> ${pte2.pBlockId}`);
      return otherBlocksDuplicated;
    }
    if (!this.writable.has(pte2.pBlockId)) {
      otherBlocksDuplicated.push(pte2.pBlockId);
      if (sideEffects) pte2.pBlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, pte2.pBlockId, vAddress);
    }

    const p3BlockId = pte2.pBlockId;
    /* c8 ignore next unreachable */
    if (sideEffects && p3BlockId >= pBlockId) throw new Error(`Block for p3 has moved up (${p3BlockId} > ${pBlockId})`);
    const page3 = await this.getPTCached(p3BlockId);
    const pte3 = this.getPTE(page3, p3A);
    /* c8 ignore next 4 unreachable */
    if (!pte3.valid)
      throw new Error(
        `Translation ${pBlockId} -> ${vBlockId} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`,
      );
    if (pBlockId === pte3.pBlockId) {
      if (sideEffects) {
        pte3.pBlockId = await this.duplicateForWriting(pte3.pBlockId, vAddress, false);
        this.updatePTE(page3, p3BlockId, p3A, pte3.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
      }
      /* c8 ignore next debug */
      if (this.debug > 1 && sideEffects) console.log(`  Moved ${pBlockId} --> ${pte3.pBlockId}`);
      /* c8 ignore next unreachable */
      if (pte3.pBlockId > pBlockId) throw new Error(`Block for the user has moved up (${pte3.pBlockId} > ${pBlockId})`);
      /* c8 ignore next unreachable */
    } else throw new Error(`Block ${pBlockId} was not found in address ${vAddress}! (~${vBlockId} + ${offset})`);
    return otherBlocksDuplicated;
  }

  /**
   * Writes the buffer into an address. Writes the whole buffer by default.
   * May allocate without changing virtual address if needed.
   */
  public async write(
    address: VirtualAddress, // TODO if writing whole block duplicateforwrite can skip read
    buffer: ByteString,
    startInBufferInBytes: number = 0,
    lengthToWriteInBytes: number = buffer.length - startInBufferInBytes,
  ): Promise<void> {
    const [vBlockId, offset] = this.decomposeAddress(address);
    if (lengthToWriteInBytes + offset > this.BLOCK_SIZE) throw new Error(`Unimplemented`);
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);

    await lockAcquire(this.writeLock);

    let p0BlockId = this.root;
    if (!this.writable.has(p0BlockId)) {
      p0BlockId = await this.duplicateForWriting(p0BlockId, address, true);
      this.root = p0BlockId;
    }

    const page0 = await this.getPTCached(p0BlockId);
    const pte0 = this.getPTE(page0, p0A);
    if (!pte0.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);
    pte0.pBlockId = await this.ensurePageWritable(page0, p0BlockId, p0A, pte0.pBlockId, address);

    const p1BlockId = pte0.pBlockId;
    const page1 = await this.getPTCached(p1BlockId);
    const pte1 = this.getPTE(page1, p1A);
    if (!pte1.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);
    pte1.pBlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, pte1.pBlockId, address);

    const p2BlockId = pte1.pBlockId;
    const page2 = await this.getPTCached(p2BlockId);
    const pte2 = this.getPTE(page2, p2A);
    if (!pte2.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);
    pte2.pBlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, pte2.pBlockId, address);

    const p3BlockId = pte2.pBlockId;
    const page3 = await this.getPTCached(p3BlockId);
    const pte3 = this.getPTE(page3, p3A);
    if (!pte3.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);
    const oldPBlockId = pte3.pBlockId;
    if (!this.writable.has(pte3.pBlockId)) {
      pte3.pBlockId = await this.duplicateForWriting(pte3.pBlockId, address, false);
      this.updatePTE(page3, p3BlockId, p3A, pte3.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
    }

    lockRelease(this.writeLock);

    const pBlockId = pte3.pBlockId;
    const pAddress = pBlockId * this.BLOCK_SIZE + offset;
    await this.realFile.write(
      buffer.subarray(startInBufferInBytes, startInBufferInBytes + lengthToWriteInBytes) as Buffer,
      pAddress,
    );
    /* c8 ignore next 4 debug */
    if (this.debug > 0)
      console.log(
        `Wrote ${address} (~${vBlockId} x-> ${oldPBlockId} -> ${pBlockId}): ${buffer.subarray(startInBufferInBytes, startInBufferInBytes + lengthToWriteInBytes).toString('ascii', 0, 30)}`,
      );
  }

  private async calculateFileTrim(): Promise<[blocksToMove: PhysicalBlockId[], newSize: NumberOfBytes]> {
    const safeBlocksToCallMove: PhysicalBlockId[] = [];
    let blocksToCallMoveSpeculative: PhysicalBlockId[] = [];
    const blocksMoved = new Set<PhysicalBlockId>();
    let newFileSizeBlocks = this.fileSize / this.BLOCK_SIZE;
    let safeNewFileSizeBlocks = newFileSizeBlocks;
    let nFreeWritableBlocks = this.freewritable.size;
    let nFreeReadonlyBlocks = this.freereadonly.size;

    for (let lastPBlockId = newFileSizeBlocks - 1; lastPBlockId > 0 && nFreeWritableBlocks >= 0; lastPBlockId--) {
      if (lastPBlockId % this.ENTRIES_PER_PAGE === 1) lastPBlockId--; // skip backref block
      newFileSizeBlocks = lastPBlockId;
      // Calculate consequences of trimming 1 block
      const movedBefore = blocksMoved.has(lastPBlockId);
      const freereadonly = this.freereadonly.has(lastPBlockId);
      if (freereadonly || movedBefore) nFreeReadonlyBlocks--;
      const freewritable = this.freewritable.has(lastPBlockId);
      if (freewritable) nFreeWritableBlocks--;

      if (!freereadonly && !freewritable && !movedBefore) {
        // try moving
        blocksToCallMoveSpeculative.push(lastPBlockId);
        blocksMoved.add(lastPBlockId);
        nFreeWritableBlocks--;
        if (!this.writable.has(lastPBlockId)) {
          // maybe have to move page tables
          const blocksOnPath = await this.movePBlock(lastPBlockId, false);
          for (const b of blocksOnPath)
            if (!blocksMoved.has(b)) {
              blocksMoved.add(b);
              nFreeReadonlyBlocks++;
              nFreeWritableBlocks--;
            }
        }
      }

      const nBlocksFreeList = this.calculateStorageForFreeList(nFreeReadonlyBlocks, nFreeWritableBlocks);
      if (nFreeWritableBlocks >= 0 && nFreeWritableBlocks >= nBlocksFreeList) {
        // We are in a valid state 🎉
        if (blocksToCallMoveSpeculative.length > 0) {
          safeBlocksToCallMove.push(...blocksToCallMoveSpeculative);
          blocksToCallMoveSpeculative = [];
        }
        safeNewFileSizeBlocks = newFileSizeBlocks;
      }
    }
    return [safeBlocksToCallMove, safeNewFileSizeBlocks * this.BLOCK_SIZE];
  }

  /**
   * Apply all changes made to the file since previous commit.
   */
  public async commit(): Promise<void> {
    await lockAcquire(this.writeLock);
    /* c8 ignore next debug */
    if (this.debug === -2) await this.printDiagram('before commit', false);
    // Can already trim the file, carefully ensuring freeList will fit
    const sizeBeforeTrim = this.fileSize;
    const [toMove, sizeBeforeAlloc] = await this.calculateFileTrim();
    for (let i = sizeBeforeAlloc / this.BLOCK_SIZE; i < sizeBeforeTrim / this.BLOCK_SIZE; i++)
      this.freewritable.delete(i); // have to force blocks not to move outside new file size bc freewritable is not sorted
    for (const pBlockId of toMove) await this.movePBlock(pBlockId);
    this.freereadonly.forEach((b) => this.vtCache.delete(b));
    /* c8 ignore next unreachable */
    if (this.fileSize > sizeBeforeTrim) throw new Error('Uncalculated allocation while moving');
    this.fileSize = sizeBeforeAlloc;
    for (let i = sizeBeforeAlloc / this.BLOCK_SIZE; i < sizeBeforeTrim / this.BLOCK_SIZE; i++) {
      this.freereadonly.delete(i);
      this.brCache.delete(i);
    }
    /* c8 ignore next debug */
    if (this.debug === -2) await this.printDiagram('after trim', false);

    const npfl = this.calculateStorageForFreeList(this.freereadonly.size, this.freewritable.size);
    const blocksForFreeList: number[] = [];
    for (let i = 0; i < npfl; i++) {
      blocksForFreeList.push(await this.allocPhysicalBlock(-this.BLOCK_SIZE, false)); // will always be free, so no backref
    }
    /* c8 ignore next 2 unreachable */
    if (this.fileSize > sizeBeforeAlloc && toMove.length > 0)
      throw new Error('File grew after successful trim => corrupted');
    this.freewritable = this.freewritable.union(this.freereadonly);
    this.freereadonly = new Set(blocksForFreeList);

    await this.writeFreeList([...this.freewritable], blocksForFreeList);
    await this.flushPTCache();
    await this.flushBrCache();

    const buf = Buffer.allocUnsafe(24);
    buf.writeDoubleLE(this.root * this.BLOCK_SIZE, 0);
    this.writable.clear();
    buf.writeDoubleLE(this.fileSize, 8);
    buf.writeDoubleLE(blocksForFreeList[0] ?? 0, 16);
    await this.realFile.sync();
    await this.realFile.write(buf, 0);
    await this.realFile.sync();
    await this.realFile.truncate(this.fileSize);
    this.realFileSize = this.fileSize;
    /* c8 ignore next debug */
    if (this.debug > 0) console.log(`Commited ${this.root}`);
    /* c8 ignore next 3 debug */
    if (this.debug === -1 || this.debug === -2) {
      await this.printDiagram('Commited', this.debug === -1);
    }
    lockRelease(this.writeLock);
  }

  /* c8 ignore start debug */
  public async printDiagram(action: string, printPages = true) {
    console.log(`${action} \x1b[91m${this.root}\x1b[0m (size=${this.fileSize / this.BLOCK_SIZE})`);
    const pages = new Set<PhysicalBlockId>();
    const page0 = await this.getPTCached(this.root);
    pages.add(this.root);
    let p0C = this.countPTEs(page0);
    for (let p0A = 0; p0A < this.ENTRIES_PER_PAGE; p0A++) {
      const pte0 = this.getPTE(page0, p0A);
      if (printPages)
        console.log(
          `${p0A}: \x1b[94m${pte0.pBlockId} \x1b[3${pte0.full ? '2' : '1'}mF \x1b[3${pte0.valid ? '2' : '1'}mV\x1b[0m`,
        );
      if (!p0C) break;
      if (pte0.valid) {
        p0C--;
        const page1 = await this.getPTCached(pte0.pBlockId);
        pages.add(pte0.pBlockId);
        let p1C = this.countPTEs(page1);
        for (let p1A = 0; p1A < this.ENTRIES_PER_PAGE; p1A++) {
          const pte1 = this.getPTE(page1, p1A);
          if (printPages)
            console.log(
              `├─${p1A}: \x1b[94m${pte1.pBlockId} \x1b[3${pte1.full ? '2' : '1'}mF \x1b[3${pte1.valid ? '2' : '1'}mV\x1b[0m`,
            );
          if (!p1C) break;
          if (pte1.valid) {
            p1C--;
            const page2 = await this.getPTCached(pte1.pBlockId);
            pages.add(pte1.pBlockId);
            let p2C = this.countPTEs(page2);
            for (let p2A = 0; p2A < this.ENTRIES_PER_PAGE; p2A++) {
              const pte2 = this.getPTE(page2, p2A);
              if (printPages)
                console.log(
                  `│ ├─${p2A}: \x1b[94m${pte2.pBlockId} \x1b[3${pte2.full ? '2' : '1'}mF \x1b[3${pte2.valid ? '2' : '1'}mV\x1b[0m`,
                );
              if (!p2C) break;
              if (pte2.valid) {
                p2C--;
                const page3 = await this.getPTCached(pte2.pBlockId);
                pages.add(pte2.pBlockId);
                let p3C = this.countPTEs(page3);
                for (let p3A = 0; p3A < this.ENTRIES_PER_PAGE; p3A++) {
                  const pte3 = this.getPTE(page3, p3A);
                  if (printPages)
                    console.log(
                      `│ │ ├─${p3A}: \x1b[94m${pte3.pBlockId} \x1b[3${pte3.full ? '2' : '1'}mF \x1b[3${pte3.valid ? '2' : '1'}mV\x1b[0m ` +
                        (pte3.valid
                          ? `<- ~${((p0A * this.ENTRIES_PER_PAGE + p1A) * this.ENTRIES_PER_PAGE + p2A) * this.ENTRIES_PER_PAGE + p3A}`
                          : ''),
                    );
                  if (!p3C) break;
                  if (pte3.valid) {
                    p3C--;
                  }
                }
              }
            }
          }
        }
      }
    }
    let msg = 'Physical blocks: 0 ';
    for (let i = 1; i < this.fileSize / this.BLOCK_SIZE; i++) {
      msg += `\x1b[${this.writable.has(i) ? '3' : '0'}m\x1b[3${this.freewritable.has(i) ? '2' : this.freereadonly.has(i) ? '4' : pages.has(i) ? '1' : i % this.ENTRIES_PER_PAGE === 1 ? '7' : '0'}m${i}\x1b[0m `;
    }
    console.log(msg + '\x1b[0m');
    console.log(`Block count: fr=${this.freereadonly.size} fw=${this.freewritable.size} page=${pages.size}\n`);
  }
  /* c8 ignore stop */

  private calculateStorageForFreeList(freeReadOnly: number, freeWritable: number) {
    const ENTRIES_PER_BLOCK = this.ENTRIES_PER_PAGE - 1;
    let slotsInFreeWritable = freeWritable * 3;
    // put freeReadOnly into freewritable
    const FRFitsInFW = Math.min(freeReadOnly, slotsInFreeWritable);
    freeReadOnly -= FRFitsInFW;
    slotsInFreeWritable -= FRFitsInFW;
    if (slotsInFreeWritable === 0) {
      const blocksForRemainigFreeReadOnly = Math.ceil(freeReadOnly / ENTRIES_PER_BLOCK);
      return freeWritable + blocksForRemainigFreeReadOnly; // expand file to fit
    } else {
      const remSlots = slotsInFreeWritable % ENTRIES_PER_BLOCK;
      const notAllocatedFreeWritable = (slotsInFreeWritable - remSlots) / ENTRIES_PER_BLOCK;
      const blocksForNotAllocatedFreeWritable = Math.ceil(
        (notAllocatedFreeWritable - remSlots) / (ENTRIES_PER_BLOCK + 1),
      );
      return freeWritable - notAllocatedFreeWritable + blocksForNotAllocatedFreeWritable;
    }
  }

  private async writeFreeList(fl: PhysicalBlockId[], blocks: PhysicalBlockId[]) {
    for (let i = 0; i < blocks.length; i++) {
      const buf = Buffer.alloc(this.BLOCK_SIZE);
      const nb = blocks[i + 1] ?? 0;
      buf.writeDoubleLE(nb, (this.ENTRIES_PER_PAGE - 1) * 8);
      const frees = fl.slice((this.ENTRIES_PER_PAGE - 1) * i, (this.ENTRIES_PER_PAGE - 1) * (i + 1));
      for (let j = 0; j < frees.length; j++) {
        buf.writeDoubleLE(frees[j], j * 8);
      }
      await this.realFile.write(buf, blocks[i] * this.BLOCK_SIZE);
    }
  }

  private static async readFreeList(
    realFile: File,
    start: PhysicalBlockId,
    BLOCK_SIZE: NumberOfBytes,
    ENTRIES_PER_PAGE: number,
  ) {
    const frees = new Set<number>();
    const starts = new Set<number>();
    while (start) {
      starts.add(start);
      const buf = Buffer.allocUnsafe(BLOCK_SIZE);
      await realFile.read(buf, start * BLOCK_SIZE);
      start = buf.readDoubleLE((ENTRIES_PER_PAGE - 1) * 8);
      let read = buf.readDoubleLE(0);
      let j = 0;
      while (read !== 0 && j < ENTRIES_PER_PAGE - 1) {
        frees.add(read);
        j++;
        read = buf.readDoubleLE(j * 8);
      }
    }
    return [frees, starts];
  }
}
