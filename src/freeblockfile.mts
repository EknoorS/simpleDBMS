// @author Vladislav Morozov
// @date 2024-11-12

import type { Branded } from './utils.mjs';
import type { File } from './mockfile.mjs';

// mock implementation
export const BLOCK_SIZE = 4096;
const maxAddress = Number.MAX_SAFE_INTEGER; // In javascript numbers are double floating, so max 9 petabytes of address space.
if (maxAddress & (maxAddress + 1)) throw new Error(`Max address is not a power of two -1 (${maxAddress.toString(2)})`);
export type ByteString = Branded<Buffer, 'replace this'>; // placeholder

export type VirtualAddress = number;
type PhysicalAddress = number;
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
  private file: (Buffer | null)[] = [Buffer.alloc(BLOCK_SIZE)];
  private realFile: File | undefined;
  /**
   * Open the file.
   */
  public static async open(file?: File): Promise<InMemoryBlockFileMock> {
    const imf = new InMemoryBlockFileMock();
    if (!file) return imf;
    imf.realFile = file;
    const size = Math.ceil((await file.stat()).size / BLOCK_SIZE) * BLOCK_SIZE;
    if (!size) return imf;
    await file.truncate(size);
    for (let i = 0; i * BLOCK_SIZE < size; i++) {
      imf.file[i] = Buffer.alloc(BLOCK_SIZE);
      await file.read(imf.file[i]!, { position: i * BLOCK_SIZE });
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
    } else throw new Error(`Unimplemented`);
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
    const block = Buffer.alloc(BLOCK_SIZE) as ByteString;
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
}

const DEBUG = true;
const PAMASK = 0b111111111;
const PAD = 0b1_000000000;
const PTE_VALID_MASK = 0b1;
const PTE_FULL_MASK = 0b10;
const MAX_VT_CACHE_SIZE = 65536;
/**
 * Page tables.
 * Virtual address : | 11 bits: it's a float, you only get 53 | 5 ignored | 9 page | 9 page | 9 page | 9 page | 12 offset |
 * In total: 281 TB VA space + 0.4% physical for the pages
 *
 * PTE flags: | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | full | valid |
 *
 */
export class PageTableFile {
  private vtCache = new Map<number, Buffer>();
  private oldRoot: number | undefined;
  private root!: number; // Physical Block Id
  private writable = new Set<number>(); // set of physical block ids
  private realFile!: File;

  /**
   * Open the file.
   */
  public static async open(file: File): Promise<PageTableFile> {
    if (DEBUG) console.log('\nOpening...');
    const ptf = new PageTableFile();
    ptf.realFile = file;
    const size = (await file.stat()).size;
    if (size % BLOCK_SIZE)
      throw new Error(
        `Inalid file size, must be a multiple of ${BLOCK_SIZE}, but got ${size % BLOCK_SIZE} extra bytes`,
      );
    let shouldInit = false;
    if (size) {
      const buf0 = Buffer.allocUnsafe(8);
      await file.read(buf0, { position: 0 });
      const rootPA = buf0.readDoubleLE(0);
      if (!rootPA) {
        console.error('File is not a database. Overwriting...');
        shouldInit = true;
      }
      if (rootPA % BLOCK_SIZE) throw new Error(`Inalid initial block offset. Is this a database file?`);
      ptf.root = rootPA / BLOCK_SIZE;
      ptf.oldRoot = ptf.root;
    } else shouldInit = true;
    if (shouldInit) {
      const initialSize = BLOCK_SIZE * (1 /*zero block*/ + 4 /*pages*/ + 1 /*user zero block*/ + 0);
      await file.truncate(initialSize);
      const bufToWrite = Buffer.alloc(initialSize);
      ptf.root = 1;
      // on commit: bufToWrite.writeDoubleLE(BLOCK_SIZE * ptf.root, 0);
      ptf.writable.add(1);
      if (DEBUG) console.log(`    Allocated ${1}`);
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 2 + PTE_VALID_MASK, BLOCK_SIZE);
      ptf.writable.add(2);
      if (DEBUG) console.log(`    Allocated ${2}`);
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 3 + PTE_VALID_MASK, BLOCK_SIZE * 2);
      ptf.writable.add(3);
      if (DEBUG) console.log(`    Allocated ${3}`);
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 4 + PTE_VALID_MASK, BLOCK_SIZE * 3);
      ptf.writable.add(4);
      if (DEBUG) console.log(`    Allocated ${4}`);
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 5 + PTE_VALID_MASK, BLOCK_SIZE * 4);
      ptf.writable.add(5);
      if (DEBUG) console.log(`    Allocated ${5}`);
      await file.writev([bufToWrite], 0);
      if (DEBUG) console.log(`Allocated ~${0} -> ${5}`);
    }
    if (DEBUG) console.log(`Opened ${ptf.root}`);
    return ptf;
  }

  private async dupForW(pBlockId: number, page = false): Promise<number> {
    if (this.writable.has(pBlockId)) throw new Error('Redundant');
    const pBlockId2 = await this.allocPhysicalBlock();
    let pBlock: Buffer;
    if (page) {
      pBlock = await this.getPT(pBlockId);
    } else {
      const buf = Buffer.allocUnsafe(BLOCK_SIZE);
      await this.realFile.read(buf, { position: pBlockId * BLOCK_SIZE });
      pBlock = buf;
    }
    await this.realFile.writev([pBlock], pBlockId2 * BLOCK_SIZE);
    await this._free(pBlockId);
    if (DEBUG) console.log(`  Duped ${pBlockId} -> ${pBlockId2}`);
    return pBlockId2;
  }

  private async updatePTE(parentPage: Buffer, parentPagePBlockId: number, parentPageA: number, newPTE: number) {
    const oldPTE = this.getPTE(parentPage, parentPageA);
    if (!this.writable.has(parentPagePBlockId)) throw new Error(`Parent page ${parentPagePBlockId} not writable.`);
    parentPage.writeDoubleLE(newPTE, parentPageA! * 8);
    await this.realFile.writev([parentPage], parentPagePBlockId * BLOCK_SIZE);
    if (DEBUG)
      console.log(
        `    Updated ${parentPagePBlockId}:${parentPageA} to ${JSON.stringify(this.getPTE(parentPage, parentPageA))} (was ${JSON.stringify(oldPTE)})`,
      );
  }

  private async ensurePageWritable(
    parentPage: Buffer,
    parentPagePBlockId: number,
    parentPageA: number,
    pagePBlockId: number,
  ) {
    if (!this.writable.has(pagePBlockId)) {
      pagePBlockId = await this.dupForW(pagePBlockId, true);
      this.updatePTE(parentPage, parentPagePBlockId, parentPageA, pagePBlockId * BLOCK_SIZE + PTE_VALID_MASK);
    }
    return pagePBlockId;
  }

  private async getPT(pBlockId: number): Promise<Buffer> {
    let pBlock = this.vtCache.get(pBlockId);
    if (pBlock === undefined) {
      const buf = Buffer.allocUnsafeSlow(BLOCK_SIZE);
      await this.realFile.read(buf, { position: pBlockId * BLOCK_SIZE });
      this.vtCache.set(pBlockId, buf);
      pBlock = buf;
    }
    return pBlock;
  }

  private getPTE(pBlock: Buffer, pA: number) {
    const pte = pBlock.readDoubleLE(pA * 8);
    const [pBlockId, offset] = decomposeAddress(pte);
    const valid = Boolean(offset & PTE_VALID_MASK);
    return { pte: pte, pBlockId: pBlockId, valid: valid };
  }

  private decomposeVBlockId(vBlockId: number) {
    const p3A = vBlockId & PAMASK;
    let rest = (vBlockId - p3A) / PAD;
    const p2A = rest & PAMASK;
    rest = (rest - p2A) / PAD;
    const p1A = rest & PAMASK;
    rest = (rest - p1A) / PAD;
    const p0A = rest & PAMASK;
    return [p0A, p1A, p2A, p3A];
  }

  /**
   * Returns the block at address, or a continuous chunk from address with specified length, which must be in one block. 0 block always exists.
   * It is not allowed to read after free.
   */
  public async read(address: VirtualAddress, length?: number): Promise<ByteString> {
    const [vBlockId, offset] = decomposeAddress(address);
    if (length && length + offset > BLOCK_SIZE) throw new Error(`Unimplemented`);
    if (!length && offset !== 0)
      throw new Error(`Attempted to read whole block @${address} with non-zero offset ${offset}`);
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    var pBlockId = this.root;

    var page = await this.getPT(pBlockId);
    var pte = this.getPTE(page, p0A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p1A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p2A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p3A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);

    pBlockId = pte.pBlockId;
    const pAddress = pBlockId * BLOCK_SIZE + offset;
    if (!length) length = BLOCK_SIZE;
    const buf = Buffer.allocUnsafe(length);
    await this.realFile.read(buf, { position: pAddress });
    if (DEBUG) console.log(`Read ${address} (~${vBlockId} -> ${pBlockId}): ${buf.toString('ascii', 0, 30)}`);
    return buf as ByteString;
  }

  private async _free(pBlockId: number): Promise<void> {
    if (DEBUG) console.log(`    Freed ${pBlockId}`);
    return Promise.resolve();
  }

  private countPTEs(page: Buffer) {
    let count = 0;
    for (let i = 0; i < 255; i++) {
      if (this.getPTE(page, i).valid) count++;
    }
    return count;
  }

  /**
   * Frees the block. Must be called whenever a block will never be accessed again.
   */
  public async free(address: VirtualAddress, length?: number): Promise<void> {
    const [vBlockId, offset] = decomposeAddress(address);
    if (length && length > BLOCK_SIZE) throw new Error('Unimplemented');
    if (offset) throw new Error(`Attempted to free @${address} with non-zero offset ${address & OFFSET_MASK}`);
    if (vBlockId === 0) throw new Error('Cannot free the 0th block');
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    let p0BlockId = this.root;

    const page0 = await this.getPT(p0BlockId);
    const count0 = this.countPTEs(page0);
    var pte = this.getPTE(page0, p0A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);

    let p1BlockId = pte.pBlockId;
    const page1 = await this.getPT(p1BlockId);
    const count1 = this.countPTEs(page1);
    pte = this.getPTE(page1, p1A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);

    let p2BlockId = pte.pBlockId;
    const page2 = await this.getPT(p2BlockId);
    const count2 = this.countPTEs(page2);
    pte = this.getPTE(page2, p2A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);

    let p3BlockId = pte.pBlockId;
    const page3 = await this.getPT(p3BlockId);
    const count3 = this.countPTEs(page3);
    pte = this.getPTE(page3, p3A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);

    const pBlockId = pte.pBlockId;
    await this._free(pBlockId);

    // Actually update the page table
    if (count0 + count1 + count2 + count3 === 4) throw new Error('Somehow managed to free everything');
    else {
      // Ensure root writable
      if (!this.writable.has(p0BlockId)) {
        p0BlockId = await this.dupForW(p0BlockId, true);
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
        if (count2 + count3 === 2) {
          // Page 2 has to be removed
          await this.updatePTE(page1, p1BlockId, p1A, 0);
          await this._free(p2BlockId);
          await this._free(p3BlockId);
        } else {
          p2BlockId = await this.ensurePageWritable(page1, p1BlockId, p1A, p2BlockId);
          if (count3 === 1) {
            // Page 3 has to be removed
            await this.updatePTE(page2, p2BlockId, p2A, 0);
            await this._free(p3BlockId);
          } else {
            p3BlockId = await this.ensurePageWritable(page2, p2BlockId, p2A, p3BlockId);
            // Only the block was removed
            await this.updatePTE(page3, p3BlockId, p3A, 0);
          }
        }
      }
    }

    if (DEBUG) console.log(`Freed ~${vBlockId} -> ${pBlockId}`);
  }

  private async allocPTBlock() {
    const buf = Buffer.alloc(BLOCK_SIZE);
    const pBlockId = await this.allocPhysicalBlock(true, buf);
    this.vtCache.set(pBlockId, buf);
    return pBlockId;
  }

  private async allocPhysicalBlock(fill = false, buf?: Buffer) {
    const size = (await this.realFile.stat()).size;
    if (size & OFFSET_MASK) throw new Error(`Invalid file size ${size}, ${size & OFFSET_MASK} extra bytes.`);
    await this.realFile.truncate(size + BLOCK_SIZE);
    if (fill || buf) await this.realFile.writev([buf ?? Buffer.alloc(BLOCK_SIZE)], size);
    const pBlockId = size / BLOCK_SIZE;
    this.writable.add(pBlockId);
    if (DEBUG) console.log(`    Allocated ${pBlockId}`);
    return pBlockId;
  }

  private async findPTSlotRec(page: Buffer, lengthInBlocks = 1, depth = 0): Promise<number> {
    if (lengthInBlocks > 1) throw new Error('Unimplemented');
    for (let pA = 0; pA < BLOCK_SIZE / 8; pA++) {
      const pte = page.readDoubleLE(pA * 8);
      const [nppBlockId, flags] = decomposeAddress(pte);
      if (flags & PTE_FULL_MASK) continue;
      if (depth === 3 && flags & PTE_VALID_MASK) continue;
      if (depth === 3 || !(flags & PTE_VALID_MASK)) return pA;
      const npBlock = await this.getPT(nppBlockId);
      const vBlockIdPart = await this.findPTSlotRec(npBlock, lengthInBlocks, depth + 1);
      return vBlockIdPart + pA * 512 ** (3 - depth);
    }
    throw new Error('Did not find any slot to allocate to');
  }

  /**
   * Allocate a new block or enough consecutive blocks to fit length bytes.
   */
  public async alloc(length?: number): Promise<VirtualAddress> {
    if (length && length > BLOCK_SIZE) throw new Error('Unimplemented');
    const p0Block = await this.getPT(this.root);
    const vBlockId = await this.findPTSlotRec(p0Block);

    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    var pBlockId = this.root;
    if (!this.writable.has(pBlockId)) {
      pBlockId = await this.dupForW(pBlockId, true);
      this.root = pBlockId;
    }

    var page = await this.getPT(pBlockId);
    var pte = this.getPTE(page, p0A);
    if (!pte.valid) {
      pte.pBlockId = await this.allocPTBlock();
      await this.updatePTE(page, pBlockId, p0A, pte.pBlockId * BLOCK_SIZE + PTE_VALID_MASK);
    } else pte.pBlockId = await this.ensurePageWritable(page, pBlockId, p0A, pte.pBlockId);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p1A);
    if (!pte.valid) {
      pte.pBlockId = await this.allocPTBlock();
      await this.updatePTE(page, pBlockId, p1A, pte.pBlockId * BLOCK_SIZE + PTE_VALID_MASK);
    } else pte.pBlockId = await this.ensurePageWritable(page, pBlockId, p1A, pte.pBlockId);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p2A);
    if (!pte.valid) {
      pte.pBlockId = await this.allocPTBlock();
      await this.updatePTE(page, pBlockId, p2A, pte.pBlockId * BLOCK_SIZE + PTE_VALID_MASK);
    } else pte.pBlockId = await this.ensurePageWritable(page, pBlockId, p2A, pte.pBlockId);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p3A);
    if (pte.valid) throw new Error(`Cannot allocate: Page ~${vBlockId} -> ${pte.pBlockId} exists`);
    pte.pBlockId = await this.allocPhysicalBlock();
    await this.updatePTE(page, pBlockId, p3A, pte.pBlockId * BLOCK_SIZE + PTE_VALID_MASK);

    if (DEBUG) console.log(`Allocated ~${vBlockId} -> ${pte.pBlockId}`);
    return vBlockId * BLOCK_SIZE;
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
    const [vBlockId, offset] = decomposeAddress(address);
    if (lengthToWrite + offset > BLOCK_SIZE) throw new Error(`Unimplemented`);
    const [p0A, p1A, p2A, p3A] = this.decomposeVBlockId(vBlockId);
    var pBlockId = this.root;
    if (!this.writable.has(pBlockId)) {
      pBlockId = await this.dupForW(pBlockId, true);
      this.root = pBlockId;
    }

    var page = await this.getPT(pBlockId);
    var pte = this.getPTE(page, p0A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A} <- here, ${p1A}, ${p2A}, ${p3A} + ${offset})`);
    pte.pBlockId = await this.ensurePageWritable(page, pBlockId, p0A, pte.pBlockId);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p1A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A} <- here, ${p2A}, ${p3A} + ${offset})`);
    pte.pBlockId = await this.ensurePageWritable(page, pBlockId, p1A, pte.pBlockId);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p2A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A} <- here, ${p3A} + ${offset})`);
    pte.pBlockId = await this.ensurePageWritable(page, pBlockId, p2A, pte.pBlockId);

    pBlockId = pte.pBlockId;
    page = await this.getPT(pBlockId);
    pte = this.getPTE(page, p3A);
    if (!pte.valid)
      throw new Error(`Address ${address} is invalid! (${p0A}, ${p1A}, ${p2A}, ${p3A} <- here + ${offset})`);
    const oldPBlockId = pte.pBlockId;
    if (!this.writable.has(pte.pBlockId)) {
      pte.pBlockId = await this.dupForW(pte.pBlockId, false);
      await this.updatePTE(page, pBlockId, p3A, pte.pBlockId * BLOCK_SIZE + PTE_VALID_MASK);
    }

    pBlockId = pte.pBlockId;
    const pAddress = pBlockId * BLOCK_SIZE + offset;
    await this.realFile.writev([buffer.subarray(startInBuffer, startInBuffer + lengthToWrite)], pAddress);
    if (DEBUG)
      console.log(
        `Wrote ${address} (~${vBlockId} x-> ${oldPBlockId} -> ${pBlockId}): ${buffer.subarray(startInBuffer, startInBuffer + lengthToWrite).toString('ascii', 0, 30)}`,
      );
  }

  /**
   * Apply all changes made to the file since previous commit.
   */
  public async commit(): Promise<void> {
    const buf = Buffer.allocUnsafe(8);
    buf.writeDoubleLE(this.root * BLOCK_SIZE, 0);
    this.writable.clear();
    await this.realFile.writev([buf], 0);
    if (DEBUG) console.log(`Commited ${this.root}`);
  }
}
