// @author Vladislav Morozov
// @date 2024-11-5

import type { Branded } from './utils.mjs';

// mock implementation
export const BLOCK_SIZE = 4096;

type ByteString = Branded<Buffer, 'replace this'>; // placeholder

export type BlockAddress = Branded<number, 'Block address from freeblockfile.mts'>;
type BlockOffset = Branded<number, 'INTERNAL block offset from freeblockfile.mts'>;

/**
 * All writing methods must be awaited, reading cannot run in parallel with writing.
 */
export type BlockFile = InMemoryBlockFileMock;

export class InMemoryBlockFileMock {
  private file: (Buffer | null)[] = [Buffer.alloc(BLOCK_SIZE)];
  private userBlock = 0 as BlockOffset;
  /**
   * Open the file.
   */
  public static open(_file: File): BlockFile {
    return new InMemoryBlockFileMock();
  }

  /**
   * Returns block at address. 0 is a special address block at which can be virtually replaced with
   * a special function and definitively replaced on commit.
   * It is not allowed to read after free.
   */
  public read(address: BlockAddress): ByteString {
    if (address === 0) return this.file[this.userBlock] as ByteString;
    if ((address as number as BlockOffset) === this.userBlock || address >= this.file.length || address < 0)
      throw new Error(`Invalid address @${address}`);
    const block = this.file[address];
    if (block === null) throw new Error(`Accessed block @${address} after free`);
    return block as ByteString;
  }

  private _free(address: BlockOffset): void {
    if (this.file[address] === null) throw new Error(`Freed block @${address} after free`);
    this.file[address] = null;
  }
  /**
   * Frees the block. Must be called whenever a block will never be accessed again.
   */
  public free(address: BlockAddress): void {
    if (address === 0) throw new Error('Using the 0 block is the only option');
    this._free(address as number as BlockOffset);
  }

  /**
   * Allocate a block and write to it immediately.
   */
  public wralloc(data: ByteString): BlockAddress {
    if (data.length > BLOCK_SIZE) throw new Error(`Data doesn't fit in one block (${data.length}/${BLOCK_SIZE})`);
    let block = data;
    if (data.length < BLOCK_SIZE) {
      const mutableBlock = Buffer.alloc(BLOCK_SIZE);
      data.copy(mutableBlock);
      block = mutableBlock as ByteString;
    }
    const address = this.file.push(block) - 1;
    return address as BlockAddress;
  }

  /**
   * Replace the block at 0th address temporarily. Replaced definitively on commit.
   */
  public replace0Block(newData: ByteString): void {
    this._free(this.userBlock);
    this.userBlock = this.wralloc(newData) as number as BlockOffset;
  }

  public commit(): void {}

  // Extra methods

  public readlen(address: BlockAddress, length: number): ByteString {
    const bufs: Buffer[] = [];
    let i = 0;
    for (i; i < Math.floor(length / BLOCK_SIZE); i++) {
      bufs.push(this.read((address + i) as BlockAddress));
    }
    if (i * BLOCK_SIZE <= length) {
      bufs.push(this.read((address + i) as BlockAddress).subarray(0, length % BLOCK_SIZE));
    }
    return Buffer.concat(bufs) as ByteString;
  }

  public writelen(buffer: ByteString, start: number = 0, end: number = buffer.length): BlockAddress {
    const addresses: BlockAddress[] = [];
    for (let i = start; i < end; i += BLOCK_SIZE) {
      addresses.push(this.wralloc(buffer.subarray(i, Math.min(i + BLOCK_SIZE, end)) as ByteString));
    }
    let ok = true;
    for (let i = 0; i < addresses.length - 1; i++) if (addresses[i + 1] - addresses[i] !== 1) ok = false;
    if (!ok)
      throw new Error(
        `Failed to write long buffer likely due to a concurrent write. Addresses were: ${addresses.toString()}`,
      );
    if (addresses[0] === undefined)
      throw new Error(`Did not write anything. length = ${buffer.length}, start = ${start}, end = ${end}`);
    return addresses[0];
  }
}
