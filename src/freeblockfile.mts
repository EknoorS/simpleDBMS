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
 * PTE flags: | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | full | valid |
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
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 2 + PTE_VALID_MASK, BLOCK_SIZE);
      ptf.writable.add(2);
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 3 + PTE_VALID_MASK, BLOCK_SIZE * 2);
      ptf.writable.add(3);
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 4 + PTE_VALID_MASK, BLOCK_SIZE * 3);
      ptf.writable.add(4);
      bufToWrite.writeDoubleLE(BLOCK_SIZE * 5 + PTE_VALID_MASK, BLOCK_SIZE * 4);
      ptf.writable.add(5);
      await file.writev([bufToWrite], 0);
    }
    return ptf;
  }

  private async dupForW(pBlockId: number, page = false): Promise<number> {
    if (this.writable.has(pBlockId)) throw new Error('Redundant');
    const pBlockId2 = await this.allocPhysicalBlock();
    let pBlock;
    if (page) {
      pBlock = this.vtCache.get(pBlockId);
      if (pBlock === undefined) {
        const buf = Buffer.allocUnsafeSlow(BLOCK_SIZE);
        await this.realFile.read(buf, { position: pBlockId * BLOCK_SIZE });
        this.vtCache.set(pBlockId, buf);
        pBlock = buf;
      }
    } else {
      const buf = Buffer.allocUnsafe(BLOCK_SIZE);
      await this.realFile.read(buf, { position: pBlockId * BLOCK_SIZE });
      pBlock = buf;
    }
    await this.realFile.writev([pBlock], pBlockId2 * BLOCK_SIZE);
    return pBlockId2;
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
   * Translates the address. If the intent is to write / create, copies the data over if necessary
   */
  private async translate(
    address: VirtualAddress,
    toWrite = false,
    create = false,
    free = false,
  ): Promise<PhysicalAddress> {
    if (create) toWrite = true;
    const [vBlockId, offset] = decomposeAddress(address);
    const pnA = this.decomposeVBlockId(vBlockId);
    if (toWrite && !this.writable.has(this.root)) this.root = await this.dupForW(this.root, true);
    let pBlockId = this.root;
    const initialResPath = [pBlockId, 0, 0, 0, 0];
    for (let i = 0; i < pnA.length; i++) {
      const piA = pnA[i];
      const pBlock = await this.getPT(pBlockId);
      let pte = pBlock.readDoubleLE(piA * 8);
      const pteValid = pte & PTE_VALID_MASK;
      let npBlockId: number;
      let updatePTE = false;
      if (!pteValid) {
        if (!create) throw new Error(`Address ${address} is invalid!`);
        if (i < pnA.length - 1) npBlockId = await this.allocPTBlock();
        else npBlockId = await this.allocPhysicalBlock(true);
        updatePTE = true;
      } else {
        if (i == pnA.length - 1 && create) throw new Error('Attempted to create over an existing address');
        npBlockId = decomposeAddress(pte)[0];
        if (free && i == pnA.length - 1) {
          pBlock.writeDoubleLE(0, piA * 8);
          if (!this.writable.has(pBlockId)) throw new Error('Cannot write');
          await this.realFile.writev([pBlock], pBlockId * BLOCK_SIZE);
          return npBlockId * BLOCK_SIZE + offset;
        }
        if (toWrite && !this.writable.has(npBlockId)) {
          npBlockId = await this.dupForW(npBlockId, i < pnA.length - 1);
          updatePTE = true;
        }
      }

      if (updatePTE) {
        pte = npBlockId * BLOCK_SIZE + PTE_VALID_MASK;
        pBlock.writeDoubleLE(pte, piA * 8);
        if (!this.writable.has(pBlockId)) throw new Error('Cannot write');
        await this.realFile.writev([pBlock], pBlockId * BLOCK_SIZE);
        //this.vtCache.set(pBlockId, pBlock); pBlock is sync with cache
      }
      pBlockId = npBlockId;

      initialResPath[i + 1] = pBlockId;
    }
    if (this.vtCache.size > MAX_VT_CACHE_SIZE - 4) this.vtCache.clear();
    return pBlockId * BLOCK_SIZE + offset;
  }

  /**
   * Returns the block at address, or a continuous chunk from address with specified length, which must be in one block. 0 block always exists.
   * It is not allowed to read after free.
   */
  public async read(address: VirtualAddress, length?: number): Promise<ByteString> {
    if (length && length + (address & OFFSET_MASK) > BLOCK_SIZE) throw new Error(`Unimplemented`);
    if (!length && (address & OFFSET_MASK) !== 0)
      throw new Error(`Attempted to read whole block @${address} with non-zero offset ${address & OFFSET_MASK}`);
    const pAddress = await this.translate(address);
    if (!length) length = BLOCK_SIZE;
    const buf = Buffer.allocUnsafe(length);
    await this.realFile.read(buf, { position: pAddress });
    return buf as ByteString;
  }

  private async _free(_blockId: number): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Frees the block. Must be called whenever a block will never be accessed again.
   */
  public async free(address: VirtualAddress, length?: number): Promise<void> {
    if (length && length > BLOCK_SIZE) throw new Error('Unimplemented');
    if (address & OFFSET_MASK)
      throw new Error(`Attempted to free @${address} with non-zero offset ${address & OFFSET_MASK}`);
    const pAddress = await this.translate(address, true, false, true);
    await this._free(pAddress);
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
    const vAddress = vBlockId * BLOCK_SIZE;
    await this.translate(vAddress, true, true);
    return vAddress;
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
    if (lengthToWrite && lengthToWrite + (address & OFFSET_MASK) > BLOCK_SIZE) throw new Error(`Unimplemented`);
    const pAddress = await this.translate(address, true);
    await this.realFile.writev([buffer.subarray(startInBuffer, startInBuffer + lengthToWrite)], pAddress);
  }

  /**
   * Apply all changes made to the file since previous commit.
   */
  public async commit(): Promise<void> {
    const buf = Buffer.allocUnsafe(8);
    buf.writeDoubleLE(this.root * BLOCK_SIZE, 0);
    this.writable.clear();
    await this.realFile.writev([buf], 0);
  }
}
