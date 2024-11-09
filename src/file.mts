import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';

/**
 * Minimal File interface to work with files, based on the fsPromises.fileHandle interface.
 */
export interface File {
  /**
   * The maximum N such that writes of size N at offsets that are multiples of N are atomic.
   */
  readonly sectorSize: number;
  create(): Promise<void>;
  open(): Promise<void>;
  close(): Promise<void>;
  sync(): Promise<void>;
  write(buffer: Buffer, position: number, offset?: number, length?: number): Promise<void>;
  writev(buffers: Buffer[], position: number): Promise<void>;
  read(buffer: Buffer, position: number, offset?: number, length?: number): Promise<void>;
  truncate(length: number): Promise<void>;
  stat(): Promise<{ size: number }>;
}

/**
 * Implements the File interface using a real file stored at filePath
 */
export class RealFile implements File {
  public readonly sectorSize = 512;
  public readonly filePath: string;
  private fileHandle: fsPromises.FileHandle | null;

  public constructor(filePath: string) {
    this.filePath = filePath;
    this.fileHandle = null;
  }

  public async create() {
    assert(this.fileHandle === null);
    this.fileHandle = await fsPromises.open(this.filePath, 'w+');
  }

  public async open() {
    assert(this.fileHandle === null);
    this.fileHandle = await fsPromises.open(this.filePath, 'r+');
  }

  public async close() {
    assert(this.fileHandle !== null);
    await this.fileHandle.close();
    this.fileHandle = null;
  }

  public async sync() {
    assert(this.fileHandle !== null);
    await this.fileHandle.sync();
  }

  public async write(buffer: Buffer, position: number, offset: number = 0, length: number = buffer.length - offset) {
    assert(this.fileHandle !== null);
    await this.fileHandle.write(buffer, offset, length, position);
  }

  public async writev(buffers: Buffer[], position: number) {
    assert(this.fileHandle !== null);
    await this.fileHandle.writev(buffers, position);
  }

  public async read(buffer: Buffer, position: number, offset: number = 0, length: number = buffer.length - offset) {
    assert(this.fileHandle !== null);
    await this.fileHandle.read(buffer, offset, length, position);
  }

  public async truncate(length: number) {
    assert(this.fileHandle !== null);
    await this.fileHandle.truncate(length);
  }

  public async stat(): Promise<{ size: number }> {
    assert(this.fileHandle !== null);
    return await this.fileHandle.stat();
  }
}
