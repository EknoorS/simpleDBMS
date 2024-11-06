// @author Vladislav Morozov
// @date 2024-11-6

import type { Branded } from './utils.mjs';

// mock implementation
export const BLOCK_SIZE = 4096;
const maxAddress = Number.MAX_SAFE_INTEGER; // In javascript numbers are double floating, so max 9 petabytes of address space.
if (maxAddress & (maxAddress + 1)) throw new Error(`Max address is not a power of two -1 (${maxAddress.toString(2)})`);
type ByteString = Branded<Buffer, 'replace this'>; // placeholder

export type VirtualAddress = Branded<number, 'Byte address from freeblockfile.mts'>;
const OFFSET_MASK = (BLOCK_SIZE - 1) >>> 0;
const BLOCK_MASK = (maxAddress - OFFSET_MASK) >>> 0;
/**
 * All writing methods must be awaited, reading cannot run in parallel with writing.
 */
export type BlockFile = InMemoryBlockFileMock;

type MockPhysicalAddress = { blockId: number; offset: number };
export class InMemoryBlockFileMock {
  private file: (Buffer | null)[] = [Buffer.alloc(BLOCK_SIZE)];
  /**
   * Open the file.
   */
  public static async open(_file?: File): Promise<InMemoryBlockFileMock> {
    return Promise.resolve(new InMemoryBlockFileMock());
  }

  private translate(address: VirtualAddress): MockPhysicalAddress {
    return { blockId: address & BLOCK_MASK, offset: address & OFFSET_MASK } as MockPhysicalAddress;
  }

  private validate(address: VirtualAddress) {
    if (address >= this.file.length * BLOCK_SIZE || address < 0) throw new Error(`Invalid address @${address}`);
  }

  /**
   * Returns block at address, or a continuous chunk from address with specified length, which must be in one block. 0 block always exists.
   * It is not allowed to read after free.
   */
  public async read(address: VirtualAddress, length?: number): Promise<ByteString> {
    this.validate(address);
    const start = this.translate(address);
    if (!length && start.offset !== 0)
      throw new Error(`Attempted to read whole block @${address} with non-zero offset ${start.offset}`);
    if (!length) length = BLOCK_SIZE;
    const endInclusive = this.translate((address + length - 1) as VirtualAddress);
    if (start.blockId === endInclusive.blockId) {
      const block = this.file[start.blockId];
      if (block === null) throw new Error(`Accessed block @${address} after free`);
      return Promise.resolve(block.subarray(start.offset, endInclusive.offset + 1) as ByteString);
    } else throw new Error(`Unimplemented`);
  }

  private async _free(address: number): Promise<void> {
    if (this.file[address] === null) throw new Error(`Freed block @${address} after free`);
    this.file[address] = null;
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
    await this._free(address);
  }

  /**
   * Allocate a new block or enough consecutive blocks to fit length bytes.
   */
  public async alloc(length?: number): Promise<VirtualAddress> {
    if (length && length > BLOCK_SIZE) throw new Error('Unimplemented');
    const block = Buffer.alloc(BLOCK_SIZE) as ByteString;
    const address = (this.file.push(block) - 1) * BLOCK_SIZE;
    return Promise.resolve(address as VirtualAddress);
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
    const endInclusive = this.translate((address + lengthToWrite - 1) as VirtualAddress);
    if (start.blockId === endInclusive.blockId) {
      const block = this.file[start.blockId];
      if (block === null) throw new Error(`Write to block @${address} after free`);
      buffer.copy(block, start.offset, startInBuffer, startInBuffer + lengthToWrite);
    } else throw new Error(`Unimplemented`);
    return Promise.resolve();
  }

  /**
   * Apply all changes done to the file since previous commit.
   */
  public async commit(): Promise<void> {
    return Promise.resolve();
  }
}
