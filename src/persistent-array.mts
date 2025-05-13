// @author Petar Vitorac
// @date 2025-05-06

import assert from 'assert';
import { BLOCK_SIZE, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';

export class PersistentArray {
  private dataAddress: number = 0;
  private length: number = 0; // how many elements in the array
  private allocated: number = 0; // how many allocated blocks

  constructor(
    private file: BlockFile,
    private address: VirtualAddress,
  ) {}

  /**
   * To be called exactly once after constructing the object
   */
  async init(): Promise<void> {
    const dataAddress = (await this.file.read(this.address, 4)).readInt32LE();
    if (dataAddress !== 0) {
      this.dataAddress = dataAddress;
      this.length = (await this.file.read(dataAddress, 4)).readInt32LE();
      this.allocated = (await this.file.read(dataAddress + 4, 4)).readInt32LE();
      return;
    }
    const newDataAddress = await this.file.alloc();

    this.dataAddress = newDataAddress;
    const buffDataAddress = Buffer.alloc(4);
    buffDataAddress.writeInt32LE(newDataAddress);
    await this.file.write(this.address, buffDataAddress);

    this.length = 0;
    const buffLength = Buffer.alloc(4);
    buffLength.writeInt32LE(this.length);
    await this.file.write(newDataAddress, buffLength);

    this.allocated = 1;
    const buffAllocated = Buffer.alloc(4);
    buffAllocated.writeInt32LE(this.allocated);
    await this.file.write(newDataAddress + 4, buffAllocated);
  }

  getLength(): number {
    return this.length;
  }

  async get(index: number): Promise<number> {
    assert(index < this.length);
    return (await this.file.read(this.dataAddress + (index + 2) * 4, 4)).readInt32LE();
  }

  async append(value: number): Promise<void> {
    if (this.length >= (this.allocated * BLOCK_SIZE) / 4 - 2) {
      const newAllocated = this.allocated * 2;
      const buffAllocated = Buffer.alloc(4);
      buffAllocated.writeInt32LE(newAllocated);

      const newDataAddress = await this.file.alloc(newAllocated * BLOCK_SIZE);
      const buffDataAddress = Buffer.alloc(4);
      buffDataAddress.writeInt32LE(newDataAddress);

      await this.file.write(newDataAddress + 4, buffAllocated);
      await this.file.write(this.address, buffDataAddress);

      // copy data to new address
      const oldData = Buffer.alloc(this.length * 4);
      for (let i = 0; i < this.length; i++) {
        oldData.writeInt32LE(await this.get(i), i * 4);
      }
      await this.file.write(newDataAddress + 8, oldData);

      await this.file.free(this.dataAddress, this.allocated * BLOCK_SIZE);

      this.allocated = newAllocated;
      this.dataAddress = newDataAddress;
    }

    const buffLength = Buffer.alloc(4);
    buffLength.writeInt32LE(this.length + 1);
    await this.file.write(this.dataAddress, buffLength);

    const buffValue = Buffer.alloc(4);
    buffValue.writeInt32LE(value);
    await this.file.write(this.dataAddress + (this.length + 2) * 4, buffValue);

    this.length++;
  }

  async pop(): Promise<number> {
    assert(this.length !== 0);

    const value = await this.get(this.length - 1);
    this.length--;

    if (Math.floor((4 * this.length) / BLOCK_SIZE) < Math.floor(this.allocated / 4)) {
      const newAllocated = Math.floor(this.allocated / 2);
      const buffAllocated = Buffer.alloc(4);
      buffAllocated.writeInt32LE(newAllocated);

      const newDataAddress = await this.file.alloc(newAllocated * BLOCK_SIZE);
      const buffDataAddress = Buffer.alloc(4);
      buffDataAddress.writeInt32LE(newDataAddress);

      await this.file.write(newDataAddress + 4, buffAllocated);
      await this.file.write(this.address, buffDataAddress);

      // copy data to new address
      const oldData = Buffer.alloc(this.length * 4);
      for (let i = 0; i < this.length; i++) {
        oldData.writeInt32LE(await this.get(i), i * 4);
      }
      await this.file.write(newDataAddress + 8, oldData);

      await this.file.free(this.dataAddress, this.allocated * BLOCK_SIZE);

      this.allocated = newAllocated;
      this.dataAddress = newDataAddress;
    }

    const buffLength = Buffer.alloc(4);
    buffLength.writeInt32LE(this.length);
    await this.file.write(this.dataAddress, buffLength);

    return value;
  }
}
