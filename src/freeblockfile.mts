// @author Vladislav Morozov
// @date 2024-11-25

// TODO unset fullBit
import type { ByteString } from './bytestring.mjs';
import type { File } from './file.mjs';

// mock implementation
export const BLOCK_SIZE = 4096;

export type VirtualAddress = number;
const OFFSET_MASK = (BLOCK_SIZE - 1) >>> 0;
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

  /* c8 ignore next 4 */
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
   * Cache of pages read from disk; Filled on read, pages are only evicted after commit, or if a writable page was freed.
   */
  private vtCache = new Map<PhysicalBlockId, Buffer>();
  /**
   * RW cache of backref blocks, as constantly updating them is very inefficient.
   */
  private brCache = new Map<PhysicalBlockId, Buffer>();
  //private oldRoot: number | undefined; - May be needed to compute if something is writable if not using the set.
  private root: PhysicalBlockId;
  private writable = new Set<PhysicalBlockId>(); // Blocks that were allocated after last commit
  private freewritable = new Set<PhysicalBlockId>(); // Blocks that are also free in the last commit
  private freereadonly = new Set<PhysicalBlockId>(); // Blocks that are not free in the last commit
  private fileSize: NumberOfBytes; // What the file size should be if commited now (generating freelist changes this, so not really)
  private realFile: File;

  private BLOCK_SIZE: NumberOfBytes;
  private OFFSET_MASK: number;
  private ENTRIES_PER_PAGE: number;
  private PAD: number;
  private PAMASK: number;
  private MAX_VTCACHE_SIZE: number;

  private constructor(
    realFile: File,
    root: PhysicalBlockId,
    fileSize: NumberOfBytes,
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
    this.writable = writable;
    this.freereadonly = freereadonly;
    this.freewritable = freewritable;

    this.BLOCK_SIZE = BLOCK_SIZEow;
    this.OFFSET_MASK = BLOCK_SIZEow - 1;
    this.ENTRIES_PER_PAGE = BLOCK_SIZEow / 8;
    this.PAD = BLOCK_SIZEow / 8;
    this.PAMASK = BLOCK_SIZEow / 8 - 1;
    this.MAX_VTCACHE_SIZE = MAX_VTCACHE_SIZE;
  }

  /**
   * Open the file.
   */
  public static async open(
    file: File,
    debug: number = 0,
    BLOCK_SIZEoverwriteInBytes: number = BLOCK_SIZE,
    MAX_VTCACHE_SIZE = 65536,
  ): Promise<PageTableFile> {
    if (BLOCK_SIZEoverwriteInBytes & (BLOCK_SIZEoverwriteInBytes - 1) || BLOCK_SIZEoverwriteInBytes < 32)
      throw new Error('BLOCK_SIZEow must be a power of two greater than 16');
    /* c8 ignore next */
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
      else if (fSize < size) console.error(`${size - fSize} extra bytes found. The database was not saved correctly.`);
      const freePtr = buf0.readDoubleLE(16);
      [freewritable, freereadonly] = await this.readFreeList(
        file,
        freePtr,
        BLOCK_SIZEoverwriteInBytes,
        BLOCK_SIZEoverwriteInBytes / 8,
      );
      if (!rootPA) {
        console.error('File is not a database. Overwriting...');
        shouldInit = true;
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
      writable,
      freewritable,
      freereadonly,
      debug,
      BLOCK_SIZEoverwriteInBytes,
      MAX_VTCACHE_SIZE,
    );
    if (shouldInit) {
      await file.truncate(fSize);
      if ((await ptf.alloc()) !== 0) throw new Error('Failed to allocate root');
    }
    /* c8 ignore next */
    if (debug > 0) console.log(`Opened ${root}`);
    /* c8 ignore next */
    if (debug === -1) await ptf.printDiagram('Opened');
    return ptf;
  }

  private decomposeAddress(address: NumberOfBytes): [blockId: number, offset: NumberOfBytes] {
    const offset = address & this.OFFSET_MASK;
    const blockId = (address - offset) / this.BLOCK_SIZE;
    return [blockId, offset];
  }

  private async duplicateForWriting(pBlockId: PhysicalBlockId, isAPage = false): Promise<PhysicalBlockId> {
    if (this.writable.has(pBlockId)) throw new Error('Redundant');
    const pBlockId2 = await this.allocPhysicalBlock(false);
    let pBlock: Buffer;
    if (isAPage) {
      pBlock = Buffer.from(Uint8Array.prototype.slice.call(await this.getPT(pBlockId)));
      this.vtCache.set(pBlockId2, pBlock);
    } else {
      const buf = Buffer.allocUnsafe(this.BLOCK_SIZE);
      await this.realFile.read(buf, pBlockId * this.BLOCK_SIZE);
      pBlock = buf;
    }
    await this.realFile.write(pBlock, pBlockId2 * this.BLOCK_SIZE);
    await this._free(pBlockId);
    /* c8 ignore next */
    if (this.debug > 1) console.log(`  Duped ${pBlockId} -> ${pBlockId2}`);
    return pBlockId2;
  }

  private async updatePTE(
    parentPage: Buffer,
    parentPagePBlockId: PhysicalBlockId,
    parentPageA: number,
    newPTE: number,
  ): Promise<void> {
    const oldPTE = this.getPTE(parentPage, parentPageA);
    if (!this.writable.has(parentPagePBlockId)) throw new Error(`Parent page ${parentPagePBlockId} not writable.`);
    parentPage.writeDoubleLE(newPTE, parentPageA * 8);
    await this.realFile.write(parentPage, parentPagePBlockId * this.BLOCK_SIZE);
    /* c8 ignore next 4 */
    if (this.debug > 1)
      console.log(
        `    Updated ${parentPagePBlockId}:${parentPageA} to ${JSON.stringify(this.getPTE(parentPage, parentPageA))} (was ${JSON.stringify(oldPTE)})`,
      );
  }

  private async ensurePageWritable(
    parentPage: Buffer,
    parentPagePBlockId: PhysicalBlockId,
    parentPageA: number,
    pagePBlockId: PhysicalBlockId,
  ): Promise<PhysicalBlockId> {
    if (!this.writable.has(pagePBlockId)) {
      const pte = this.getPTE(parentPage, parentPageA);
      pagePBlockId = await this.duplicateForWriting(pagePBlockId, true);
      await this.updatePTE(
        parentPage,
        parentPagePBlockId,
        parentPageA,
        pagePBlockId * this.BLOCK_SIZE + PTE_VALID_MASK + (pte.full ? PTE_FULL_MASK : 0),
      );
    }
    return pagePBlockId;
  }

  private async getPT(pBlockId: PhysicalBlockId): Promise<Buffer> {
    let pBlock = this.vtCache.get(pBlockId);
    if (this.vtCache.size >= this.MAX_VTCACHE_SIZE) {
      this.vtCache.clear();
      if (pBlock !== undefined) this.vtCache.set(pBlockId, pBlock);
    }
    if (pBlock === undefined) {
      const buf = Buffer.allocUnsafeSlow(this.BLOCK_SIZE);
      await this.realFile.read(buf, pBlockId * this.BLOCK_SIZE);
      this.vtCache.set(pBlockId, buf);
      pBlock = buf;
    }
    return pBlock;
  }

  private getPTE(pBlock: Buffer, pA: number) {
    const pte = pBlock.readDoubleLE(pA * 8);
    const [pBlockId, offset] = this.decomposeAddress(pte);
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
    const p0BlockId = this.root;

    const page0 = await this.getPT(p0BlockId);
    const pte0 = this.getPTE(page0, p0A);
    if (!pte0.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);

    const p1BlockId = pte0.pBlockId;
    const page1 = await this.getPT(p1BlockId);
    const pte1 = this.getPTE(page1, p1A);
    if (!pte1.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);

    const p2BlockId = pte1.pBlockId;
    const page2 = await this.getPT(p2BlockId);
    const pte2 = this.getPTE(page2, p2A);
    if (!pte2.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);

    const p3BlockId = pte2.pBlockId;
    const page3 = await this.getPT(p3BlockId);
    const pte3 = this.getPTE(page3, p3A);
    if (!pte3.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);

    const pBlockId = pte3.pBlockId;
    const pAddress = pBlockId * this.BLOCK_SIZE + offset;
    if (!lengthInBytes) lengthInBytes = this.BLOCK_SIZE;
    const buf = Buffer.allocUnsafe(lengthInBytes);
    await this.realFile.read(buf, pAddress);
    /* c8 ignore next */
    if (this.debug > 0) console.log(`Read ${address} (~${vBlockId} -> ${pBlockId}): ${buf.toString('ascii', 0, 30)}`);
    return buf as ByteString;
  }

  private async _free(pBlockId: PhysicalBlockId): Promise<void> {
    if (this.writable.has(pBlockId)) {
      if (
        (pBlockId + 1) * this.BLOCK_SIZE === this.fileSize ||
        (pBlockId % this.ENTRIES_PER_PAGE === 0 && (pBlockId + 2) * this.BLOCK_SIZE === this.fileSize) // can discard a backref block
      ) {
        this.fileSize = pBlockId * this.BLOCK_SIZE;
        let npBlockId = pBlockId - 1;
        while (
          this.freewritable.has(npBlockId) ||
          (npBlockId % this.ENTRIES_PER_PAGE === 1 && this.freewritable.has(npBlockId - 1)) // can discard a backref block
        ) {
          this.freewritable.delete(npBlockId);
          this.fileSize = npBlockId * this.BLOCK_SIZE;
          npBlockId--;
        }
      } else this.freewritable.add(pBlockId);
      this.writable.delete(pBlockId);
      this.vtCache.delete(pBlockId);
    } else this.freereadonly.add(pBlockId);
    /* c8 ignore next */
    if (this.debug > 2) console.log(`    Freed ${pBlockId}`);
    return Promise.resolve();
  }

  private countPTEs(page: Buffer) {
    let count = 0;
    for (let i = 0; i < this.ENTRIES_PER_PAGE; i++) {
      if (this.getPTE(page, i).valid) count++;
    }
    return count;
  }

  private countFullPTEs(page: Buffer) {
    let count = 0;
    for (let i = 0; i < this.ENTRIES_PER_PAGE; i++) {
      if (this.getPTE(page, i).full) count++;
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
    let p0BlockId = this.root;

    let page0 = await this.getPT(p0BlockId);
    const count0 = this.countPTEs(page0);
    const pte0 = this.getPTE(page0, p0A);
    if (!pte0.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);

    let p1BlockId = pte0.pBlockId;
    let page1 = await this.getPT(p1BlockId);
    const count1 = this.countPTEs(page1);
    const pte1 = this.getPTE(page1, p1A);
    if (!pte1.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);

    let p2BlockId = pte1.pBlockId;
    let page2 = await this.getPT(p2BlockId);
    const count2 = this.countPTEs(page2);
    const pte2 = this.getPTE(page2, p2A);
    if (!pte2.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);

    let p3BlockId = pte2.pBlockId;
    let page3 = await this.getPT(p3BlockId);
    const count3 = this.countPTEs(page3);
    const pte3 = this.getPTE(page3, p3A);
    if (!pte3.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);

    const pBlockId = pte3.pBlockId;
    await this._free(pBlockId);
    // Actually update the page table
    if (count0 + count1 + count2 + count3 === 4) throw new Error('Somehow managed to free everything');
    else {
      // Ensure root writable
      if (!this.writable.has(p0BlockId)) {
        p0BlockId = await this.duplicateForWriting(p0BlockId, true);
        page0 = await this.getPT(p0BlockId);
        this.root = p0BlockId;
      }
      if (count1 + count2 + count3 === 3) {
        // Page 1 has to be removed
        await this.updatePTE(page0, p0BlockId, p0A, 0);
        await this._free(p1BlockId);
        await this._free(p2BlockId);
        await this._free(p3BlockId);
      } else {
        p1BlockId = await this.ensurePageWritable(page0, p0BlockId, p0A, p1BlockId);
        page1 = await this.getPT(p1BlockId);
        if (pte0.full) {
          await this.updatePTE(page0, p0BlockId, p0A, p1BlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
        }
        if (count2 + count3 === 2) {
          // Page 2 has to be removed
          await this.updatePTE(page1, p1BlockId, p1A, 0);
          await this._free(p2BlockId);
          await this._free(p3BlockId);
        } else {
          p2BlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, p2BlockId);
          page2 = await this.getPT(p2BlockId);
          if (pte1.full) {
            await this.updatePTE(page1, p1BlockId, p1A, p2BlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
          }
          if (count3 === 1) {
            // Page 3 has to be removed
            await this.updatePTE(page2, p2BlockId, p2A, 0);
            await this._free(p3BlockId);
          } else {
            p3BlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, p3BlockId);
            page3 = await this.getPT(p3BlockId);
            if (pte2.full) {
              await this.updatePTE(page2, p2BlockId, p2A, p3BlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
            }
            // Only the block was removed
            await this.updatePTE(page3, p3BlockId, p3A, 0);
          }
        }
      }
    }

    /* c8 ignore next */
    if (this.debug > 0) console.log(`Freed ~${vBlockId} -> ${pBlockId}`);
  }

  private async allocPTBlock() {
    const buf = Buffer.alloc(this.BLOCK_SIZE);
    const pBlockId = await this.allocPhysicalBlock(true, buf);
    this.vtCache.set(pBlockId, buf);
    return pBlockId;
  }

  private async allocPhysicalBlock(fill = true, buf?: Buffer) {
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
      let extraSize = this.BLOCK_SIZE;
      if ((size / this.BLOCK_SIZE) % this.ENTRIES_PER_PAGE === 0) extraSize = 2 * this.BLOCK_SIZE; // new backref block
      this.fileSize = size + extraSize;
      await this.realFile.truncate(size + extraSize);
      pAddress = size;
      pBlockId = pAddress / this.BLOCK_SIZE;
    }
    if (fill || buf) await this.realFile.write(buf ?? Buffer.alloc(this.BLOCK_SIZE), pAddress);
    // TODO put VA into backref; free it; print it
    this.writable.add(pBlockId);
    const backrefPBlockId = pBlockId - (pBlockId % this.ENTRIES_PER_PAGE) + 1;
    const brBuf = Buffer.alloc(8);
    await this.realFile.write(brBuf, backrefPBlockId * BLOCK_SIZE + (pBlockId % this.ENTRIES_PER_PAGE) * 8);
    /* c8 ignore next */
    if (this.debug > 2) console.log(`    Allocated ${pBlockId} (${fromFree ? 'reused' : 'new'})`);
    return pBlockId;
  }

  private async findPTSlotRec(page: Buffer, lengthInBlocks = 1, depth = 0): Promise<number> {
    if (lengthInBlocks > 1) throw new Error('Unimplemented');
    for (let pA = 0; pA < this.ENTRIES_PER_PAGE; pA++) {
      const pte = page.readDoubleLE(pA * 8);
      const [nppBlockId, flags] = this.decomposeAddress(pte);
      if (flags & PTE_FULL_MASK) continue;
      if (depth === 3 && flags & PTE_VALID_MASK) continue;
      if (depth === 3 || !(flags & PTE_VALID_MASK)) return pA * this.PAD ** (3 - depth);
      const npBlock = await this.getPT(nppBlockId);
      const vBlockIdPart = await this.findPTSlotRec(npBlock, lengthInBlocks, depth + 1);
      return vBlockIdPart + pA * this.PAD ** (3 - depth);
    }
    throw new Error('Did not find any slot to allocate to');
  }

  /**
   * Allocate a new block or enough consecutive blocks to fit length bytes.
   */
  public async alloc(lengthinBytes?: number, skipFillingWithZeros = false): Promise<VirtualAddress> {
    if (lengthinBytes && lengthinBytes > this.BLOCK_SIZE) throw new Error('Unimplemented');
    if (this.root === 0) this.root = await this.allocPTBlock();
    const p0Block = await this.getPT(this.root);
    const vBlockId = await this.findPTSlotRec(p0Block);

    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    let p0BlockId = this.root;
    if (!this.writable.has(p0BlockId)) {
      p0BlockId = await this.duplicateForWriting(p0BlockId, true);
      this.root = p0BlockId;
    }

    const page0 = await this.getPT(p0BlockId);
    const pte0 = this.getPTE(page0, p0A);
    if (!pte0.valid) {
      pte0.pBlockId = await this.allocPTBlock();
      await this.updatePTE(page0, p0BlockId, p0A, pte0.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
    } else pte0.pBlockId = await this.ensurePageWritable(page0, p0BlockId, p0A, pte0.pBlockId);

    const p1BlockId = pte0.pBlockId;
    const page1 = await this.getPT(p1BlockId);
    const pte1 = this.getPTE(page1, p1A);
    if (!pte1.valid) {
      pte1.pBlockId = await this.allocPTBlock();
      await this.updatePTE(page1, p1BlockId, p1A, pte1.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
    } else pte1.pBlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, pte1.pBlockId);

    const p2BlockId = pte1.pBlockId;
    const page2 = await this.getPT(p2BlockId);
    const pte2 = this.getPTE(page2, p2A);
    if (!pte2.valid) {
      pte2.pBlockId = await this.allocPTBlock();
      await this.updatePTE(page2, p2BlockId, p2A, pte2.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
    } else pte2.pBlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, pte2.pBlockId);

    const p3BlockId = pte2.pBlockId;
    const page3 = await this.getPT(p3BlockId);
    const pte3 = this.getPTE(page3, p3A);
    if (pte3.valid) throw new Error(`Cannot allocate: Page ~${vBlockId} -> ${pte3.pBlockId} exists`);
    pte3.pBlockId = await this.allocPhysicalBlock(!skipFillingWithZeros);
    await this.updatePTE(page3, p3BlockId, p3A, pte3.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);

    if (this.countPTEs(page3) === this.ENTRIES_PER_PAGE) {
      await this.updatePTE(page2, p2BlockId, p2A, p3BlockId * this.BLOCK_SIZE + PTE_VALID_MASK + PTE_FULL_MASK);
      if (this.countFullPTEs(page2) === this.ENTRIES_PER_PAGE) {
        await this.updatePTE(page1, p1BlockId, p1A, p2BlockId * this.BLOCK_SIZE + PTE_VALID_MASK + PTE_FULL_MASK);
        if (this.countFullPTEs(page1) === this.ENTRIES_PER_PAGE) {
          await this.updatePTE(page0, p0BlockId, p0A, p1BlockId * this.BLOCK_SIZE + PTE_VALID_MASK + PTE_FULL_MASK);
        }
      }
    }

    /* c8 ignore next 2 */
    if (this.debug > 0)
      console.log(`Allocated ~${vBlockId} -> ${pte3.pBlockId} ${skipFillingWithZeros ? '(filled with garbage)' : ''}`);
    return vBlockId * this.BLOCK_SIZE;
  }

  /**
   * Writes the buffer into an address. Writes the whole buffer by default.
   * May allocate without changing virtual address if needed.
   */
  public async write(
    address: VirtualAddress,
    buffer: ByteString,
    startInBufferInBytes: number = 0,
    lengthToWriteInBytes: number = buffer.length - startInBufferInBytes,
  ): Promise<void> {
    const [vBlockId, offset] = this.decomposeAddress(address);
    if (lengthToWriteInBytes + offset > this.BLOCK_SIZE) throw new Error(`Unimplemented`);
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    let p0BlockId = this.root;
    if (!this.writable.has(p0BlockId)) {
      p0BlockId = await this.duplicateForWriting(p0BlockId, true);
      this.root = p0BlockId;
    }

    const page0 = await this.getPT(p0BlockId);
    const pte0 = this.getPTE(page0, p0A);
    if (!pte0.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);
    pte0.pBlockId = await this.ensurePageWritable(page0, p0BlockId, p0A, pte0.pBlockId);

    const p1BlockId = pte0.pBlockId;
    const page1 = await this.getPT(p1BlockId);
    const pte1 = this.getPTE(page1, p1A);
    if (!pte1.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);
    pte1.pBlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, pte1.pBlockId);

    const p2BlockId = pte1.pBlockId;
    const page2 = await this.getPT(p2BlockId);
    const pte2 = this.getPTE(page2, p2A);
    if (!pte2.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);
    pte2.pBlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, pte2.pBlockId);

    const p3BlockId = pte2.pBlockId;
    const page3 = await this.getPT(p3BlockId);
    const pte3 = this.getPTE(page3, p3A);
    if (!pte3.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);
    const oldPBlockId = pte3.pBlockId;
    if (!this.writable.has(pte3.pBlockId)) {
      pte3.pBlockId = await this.duplicateForWriting(pte3.pBlockId, false);
      await this.updatePTE(page3, p3BlockId, p3A, pte3.pBlockId * this.BLOCK_SIZE + PTE_VALID_MASK);
    }

    const pBlockId = pte3.pBlockId;
    const pAddress = pBlockId * this.BLOCK_SIZE + offset;
    await this.realFile.write(
      buffer.subarray(startInBufferInBytes, startInBufferInBytes + lengthToWriteInBytes) as Buffer,
      pAddress,
    );
    /* c8 ignore next 4 */
    if (this.debug > 0)
      console.log(
        `Wrote ${address} (~${vBlockId} x-> ${oldPBlockId} -> ${pBlockId}): ${buffer.subarray(startInBufferInBytes, startInBufferInBytes + lengthToWriteInBytes).toString('ascii', 0, 30)}`,
      );
  }

  /**
   * Apply all changes made to the file since previous commit.
   */
  public async commit(): Promise<void> {
    this.freereadonly.forEach((b) => this.vtCache.delete(b));
    const npfl = this.calculateStorageForFreeList(this.freereadonly.size + this.freewritable.size);
    const blocksForFreeList: number[] = [];
    for (let i = 0; i < npfl; i++) {
      blocksForFreeList.push(await this.allocPhysicalBlock(true));
    }
    this.freewritable = this.freewritable.union(this.freereadonly);
    this.freereadonly = new Set(blocksForFreeList);

    const freeBlocks = [...this.freewritable].sort((a, b) => b - a);
    for (const b of freeBlocks) {
      if (this.fileSize / this.BLOCK_SIZE - 1 === b) {
        this.fileSize -= this.BLOCK_SIZE;
        this.freewritable.delete(b);
      } else break;
    }
    await this.writeFreeList([...this.freewritable], blocksForFreeList);

    const buf = Buffer.allocUnsafe(24);
    buf.writeDoubleLE(this.root * this.BLOCK_SIZE, 0);
    this.writable.clear();
    buf.writeDoubleLE(this.fileSize, 8);
    buf.writeDoubleLE(blocksForFreeList[0] ?? 0, 16);
    await this.realFile.sync();
    await this.realFile.write(buf, 0);
    await this.realFile.sync();
    await this.realFile.truncate(this.fileSize);
    /* c8 ignore next */
    if (this.debug > 0) console.log(`Commited ${this.root}`);
    /* c8 ignore next 3 */
    if (this.debug === -1) {
      await this.printDiagram('Commited');
    }
  }

  /* c8 ignore start */
  public async printDiagram(action: string) {
    console.log(`${action} \x1b[94m${this.root}\x1b[0m (size=${this.fileSize / this.BLOCK_SIZE})`);
    const page0 = await this.getPT(this.root);
    let p0C = this.countPTEs(page0);
    for (let p0A = 0; p0A < this.ENTRIES_PER_PAGE; p0A++) {
      const pte0 = this.getPTE(page0, p0A);
      console.log(
        `${p0A}: \x1b[94m${pte0.pBlockId} \x1b[3${pte0.full ? '2' : '1'}mF \x1b[3${pte0.valid ? '2' : '1'}mV\x1b[0m`,
      );
      if (!p0C) break;
      if (pte0.valid) {
        p0C--;
        const page1 = await this.getPT(pte0.pBlockId);
        let p1C = this.countPTEs(page1);
        for (let p1A = 0; p1A < this.ENTRIES_PER_PAGE; p1A++) {
          const pte1 = this.getPTE(page1, p1A);
          console.log(
            `├─${p1A}: \x1b[94m${pte1.pBlockId} \x1b[3${pte1.full ? '2' : '1'}mF \x1b[3${pte1.valid ? '2' : '1'}mV\x1b[0m`,
          );
          if (!p1C) break;
          if (pte1.valid) {
            p1C--;
            const page2 = await this.getPT(pte1.pBlockId);
            let p2C = this.countPTEs(page2);
            for (let p2A = 0; p2A < this.ENTRIES_PER_PAGE; p2A++) {
              const pte2 = this.getPTE(page2, p2A);
              console.log(
                `│ ├─${p2A}: \x1b[94m${pte2.pBlockId} \x1b[3${pte2.full ? '2' : '1'}mF \x1b[3${pte2.valid ? '2' : '1'}mV\x1b[0m`,
              );
              if (!p2C) break;
              if (pte2.valid) {
                p2C--;
                const page3 = await this.getPT(pte2.pBlockId);
                let p3C = this.countPTEs(page3);
                for (let p3A = 0; p3A < this.ENTRIES_PER_PAGE; p3A++) {
                  const pte3 = this.getPTE(page3, p3A);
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
      msg += `\x1b[${this.writable.has(i) ? '3' : i % this.ENTRIES_PER_PAGE === 1 ? '9' : '0'}m\x1b[3${this.freewritable.has(i) ? '2' : this.freereadonly.has(i) ? '4' : this.vtCache.has(i) ? '1' : '0'}m${i}\x1b[0m `;
    }
    console.log(msg + '\x1b[0m\n');
  }
  /* c8 ignore stop */

  private calculateStorageForFreeList(n: number) {
    return Math.ceil(n / this.ENTRIES_PER_PAGE - 1);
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
      while (read) {
        frees.add(read);
        j++;
        read = buf.readFloatLE(j * 8);
      }
    }
    return [frees, starts];
  }
}
