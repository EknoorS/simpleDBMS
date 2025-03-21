// @author Rik Robben, Vladislav Morozov, Ward Van Nuffelen
// @date 2025-3-18

import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import random from 'random';
import type { ByteString } from './bytestring.mjs';

/**
 * Minimal File interface to work with files, based on the fsPromises.fileHandle interface.
 */
export interface File {
  /**
   * The maximum N such that writes of size N at offsets that are multiples of N are atomic.
   */
  readonly sectorSize: number;
  isOpen(): boolean;
  /**
   * Creates file for reading and writing
   */
  create(): Promise<void>;
  /**
   * Opens existing file for reading and writing
   */
  open(): Promise<void>;
  /**
   * Closes file (doesn't sync changes)
   */
  close(enofrceSync?: boolean): Promise<void>;
  /**
   * Syncs the writes made to the file to memory
   */
  sync(): Promise<void>;
  /**
   * Writes the buffer accordingly to the file (without syncing)
   *
   * @param buffer Write buffer that contains the content
   * @param position Position to write within the file
   * @param offset Offset to start writing at in the buffer (default: 0)
   * @param length Amount of bytes to write (default: length of the buffer - offset)
   */
  write(buffer: ByteString | Buffer, position: number, offset?: number, length?: number): Promise<void>;
  /**
   * Writes all the buffers in buffers vector to the file at position (without syncing)
   *
   * @param buffers Vector of buffers to write
   * @param position Position to write within the file
   */
  writev(buffers: (ByteString | Buffer)[], position: number): Promise<void>;
  /**
   * Writes the length bytes of the content of the file starting from position to the buffer starting from offset.
   *
   * @param buffer Readbuffer
   * @param position Position in the file to read
   * @param offset Offset in the readbuffer to start writing the file content to (default: 0)
   * @param length Amount of bytes to read from the file (default: buffer length - offset)
   */
  read(buffer: Buffer, position: number, offset?: number, length?: number): Promise<void>;
  /**
   * Increases or decreases file size to length bytes
   *
   * @param length New length of the file (in bytes)
   */
  truncate(length: number): Promise<void>;
  /**
   * Returns the size of the file
   */
  stat(): Promise<{ size: number }>;
}

/**
 * Implements the File interface using a real file stored at filePath, for documentation about the functions see File interface.
 */
export class RealFile implements File {
  public readonly sectorSize = 512;
  public readonly filePath: string;
  private fileHandle: fsPromises.FileHandle | null;

  /**
   * Creates the RealFile instance with given path, doesn't create or open the actual file yet.
   *
   * @param filePath Path to the file in the filesystem
   */
  public constructor(filePath: string) {
    this.filePath = filePath;
    this.fileHandle = null;
  }

  public isOpen() {
    return this.fileHandle !== null;
  }

  public async create() {
    assert(this.fileHandle === null);
    this.fileHandle = await fsPromises.open(this.filePath, 'w+');
  }

  public async open() {
    assert(this.fileHandle === null);
    this.fileHandle = await fsPromises.open(this.filePath, 'r+');
  }

  public close() {
    assert(this.fileHandle !== null);
    const fileHandle = this.fileHandle;
    this.fileHandle = null;
    return fileHandle.close();
  }

  public sync() {
    assert(this.fileHandle !== null);
    return this.fileHandle.sync();
  }

  public write(
    buffer: Buffer | ByteString,
    position: number,
    offset: number = 0,
    length: number = buffer.length - offset,
  ) {
    assert(this.fileHandle !== null);
    return this.fileHandle.write(buffer as Buffer, offset, length, position) as Promise<unknown> as Promise<void>;
  }

  public writev(buffers: (Buffer | ByteString)[], position: number) {
    assert(this.fileHandle !== null);
    return this.fileHandle.writev(buffers as Buffer[], position) as Promise<unknown> as Promise<void>;
  }

  public read(buffer: Buffer, position: number, offset: number = 0, length: number = buffer.length - offset) {
    assert(this.fileHandle !== null);
    return this.fileHandle.read(buffer, offset, length, position) as Promise<unknown> as Promise<void>;
  }

  public truncate(length: number) {
    assert(this.fileHandle !== null);
    return this.fileHandle.truncate(length);
  }

  public stat(): Promise<{ size: number }> {
    assert(this.fileHandle !== null);
    return this.fileHandle.stat();
  }
}

/**
 * MockFile that simulates a real file but is stored in memory, can also simulate crashes. For documentation about the functions see File interface.
 *
 * Crash simulation works as follows, before syncing the writes of the sectors get written to newSectors Map, upon syncing this map gets cleared
 * and all the latest writes get updated to the sectors Buffer[], when simulating a crash, it goes through all the sectors in newSectors and syncs a
 * random sector (thus not necessarily the latest, could also be no sector) to the sectors array and this is then the state of the file.
 */
export class MockFile implements File {
  public readonly sectorSize: number;
  private size: number;
  private sectors: ByteString[] = [];
  // Invariant: for each `[key, value]` in `newSectors`, and for each buffer in `value`, buffer.length === sectorSize
  private newSectors: Map<number, ByteString[]> = new Map();
  private opened: boolean;
  private crashOnSync: boolean = false;
  private crashOnWriteChance: number = 0;

  /**
   * Creates MockFile instance
   *
   * @param sectorSize Sector size to use for the mock file
   */
  public constructor(sectorSize: number = 512) {
    this.sectorSize = sectorSize;
    this.size = 0;
    this.opened = false;
  }

  public isOpen() {
    return this.opened;
  }

  public create() {
    assert(!this.opened);
    this.opened = true;
    return Promise.resolve();
  }

  public open() {
    assert(!this.opened);
    this.opened = true;
    return Promise.resolve();
  }

  public close(enofrceSync = true) {
    assert(this.opened);
    this.opened = false;
    if (enofrceSync && this.newSectors.size !== 0) throw new Error("Closed the file without sync'ing first.");
    return Promise.resolve();
  }

  public sync() {
    assert(this.opened);
    if (this.crashOnSync) {
      this.performCrash();
    }
    for (const [address, writes] of this.newSectors.entries()) {
      this.sectors[address] = writes.at(-1)!;
    }
    this.newSectors.clear();
    return Promise.resolve();
  }

  private read_sector(sectorOrdinal: number): ByteString {
    assert(this.opened);
    const i = sectorOrdinal;
    assert(0 <= i && i < this.sectors.length);
    const newSector_i = this.newSectors.get(i);
    return newSector_i ? newSector_i.at(-1)! : this.sectors[i];
  }

  private write_sector(offsetInSector: number, buffer: ByteString, sectorOrdinal: number) {
    assert(this.opened);
    assert(buffer.length <= this.sectorSize - offsetInSector);
    if (buffer.length !== this.sectorSize) {
      const sector = Buffer.from(this.read_sector(sectorOrdinal) as Buffer);
      buffer.copy(sector, offsetInSector);
      buffer = sector;
    } else buffer = Buffer.from(buffer as Buffer);
    if (!this.newSectors.has(sectorOrdinal)) this.newSectors.set(sectorOrdinal, []);
    this.newSectors.get(sectorOrdinal)!.push(buffer);
  }

  public write(
    buffer: ByteString | Buffer,
    position: number,
    offset: number = 0,
    length: number = buffer.length - offset,
  ) {
    assert(this.opened);
    return this.writev([buffer.subarray(offset, offset + length)], position);
  }

  public writev(buffers: (ByteString | Buffer)[], position: number) {
    assert(this.opened);
    if (Math.random() < this.crashOnWriteChance) {
      this.performCrash();
    }
    let buffer = Buffer.concat(buffers as Buffer[]);
    if (position + buffer.length > this.size) void this.truncate(position + buffer.length);
    let sectorOrdinal = Math.floor(position / this.sectorSize);
    let offsetInSector = position - sectorOrdinal * this.sectorSize;
    while (buffer.length > this.sectorSize - offsetInSector) {
      this.write_sector(offsetInSector, buffer.subarray(0, this.sectorSize - offsetInSector), sectorOrdinal);
      buffer = buffer.subarray(this.sectorSize - offsetInSector);
      sectorOrdinal++;
      offsetInSector = 0;
    }
    if (buffer.length > 0) this.write_sector(offsetInSector, buffer, sectorOrdinal);
    return Promise.resolve();
  }

  public read(buffer: Buffer, position: number, offset: number = 0, length: number = buffer.length - offset) {
    assert(this.opened);
    assert(0 <= position);
    assert(position + buffer.length <= this.sectors.length * this.sectorSize);
    assert(length + offset <= buffer.length);
    buffer = buffer.subarray(offset, offset + length);
    let sectorOrdinal = Math.floor(position / this.sectorSize);
    let offsetInSector = position - sectorOrdinal * this.sectorSize;
    while (buffer.length > this.sectorSize - offsetInSector) {
      const sector = this.read_sector(sectorOrdinal);
      sector.copy(buffer, 0, offsetInSector, this.sectorSize);
      buffer = buffer.subarray(this.sectorSize - offsetInSector);
      sectorOrdinal++;
      offsetInSector = 0;
    }
    const sector = this.read_sector(sectorOrdinal);
    sector.copy(buffer, 0, offsetInSector, offsetInSector + buffer.length);
    return Promise.resolve();
  }

  public truncate(length: number) {
    assert(this.opened);
    const sectorCount = Math.ceil(length / this.sectorSize);
    if (sectorCount < this.sectors.length) {
      this.sectors.length = sectorCount;
      for (const [sectorOrdinal, _writes] of this.newSectors.entries()) {
        if (sectorOrdinal >= sectorCount) this.newSectors.delete(sectorOrdinal);
      }
    } else if (sectorCount > this.sectors.length) {
      for (let sectorOrdinal = this.sectors.length; sectorOrdinal < sectorCount; sectorOrdinal++)
        this.sectors.push(Buffer.alloc(this.sectorSize));
    }
    this.size = length;
    return Promise.resolve();
  }

  public stat() {
    assert(this.opened);
    return Promise.resolve({ size: this.size });
  }

  /**
   * Performs some randomly chosen subset of the pending writes; the others are lost.
   */
  private performCrash() {
    assert(this.opened);
    for (const [sectorOrdinal, writes] of this.newSectors) {
      const nbWritesToSave = random.uniformInt(0, writes.length)();
      if (nbWritesToSave > 0) this.sectors[sectorOrdinal] = writes[nbWritesToSave - 1];
    }
    this.newSectors.clear();
    this.opened = false;
    this.crashOnSync = false;
    throw new Error('Crashed');
  }

  /**
   * Performs some randomly chosen subset of the pending writes; the others are lost.
   */
  public crash(crashOnWriteChance?: number) {
    if (crashOnWriteChance !== undefined) {
      this.crashOnWriteChance = crashOnWriteChance;
    }
    this.crashOnSync = true;
  }
}
