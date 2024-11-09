import { describe, it, beforeEach, afterEach, expect } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { RealFile } from './file.mjs';
const tempFilePath = path.join(__dirname, 'tempFile.test');

describe('RealFile', () => {
  let realFile: RealFile;

  beforeEach(() => {
    realFile = new RealFile(tempFilePath);
  });

  afterEach(async () => {
    try {
      await fs.unlink(tempFilePath); // Clean up the file after each test
    } catch {
      // Ignore if the file doesn't exist
    }
  });

  it('should create a new file with create()', async () => {
    await realFile.create();
    expect(await fs.stat(tempFilePath)).toBeDefined();
  });

  it('should open an existing file with open()', async () => {
    await fs.writeFile(tempFilePath, 'Hello, World!');
    await realFile.open();
    expect(realFile).toHaveProperty('fileHandle');
  });

  it('should close an open file with close()', async () => {
    await realFile.create();
    await realFile.close();
    await expect(realFile.close()).rejects.toThrow(); // Ensure file is already closed
  });

  it('should sync file changes with sync()', async () => {
    await realFile.create();
    await realFile.sync();
    expect(realFile).toHaveProperty('fileHandle');
  });

  it('should write a buffer to the file with write()', async () => {
    const buffer = Buffer.from('Hello, World!');
    await realFile.create();
    await realFile.write(buffer, 0, 2, 5);

    const content = await fs.readFile(tempFilePath, 'utf8');
    expect(content).toBe('llo, ');
  });

  it('should write buffers to the file with writev()', async () => {
    const buffers = [Buffer.from('Hello, '), Buffer.from('World!')];
    await realFile.create();
    await realFile.writev(buffers, 0);

    const content = await fs.readFile(tempFilePath, 'utf8');
    expect(content).toBe('Hello, World!');
  });

  it('should read data from the file with read()', async () => {
    await fs.writeFile(tempFilePath, 'Hello, World!');
    await realFile.open();

    const buffer = Buffer.alloc(5);
    buffer.write('a', 'utf8');
    await realFile.read(buffer, 2, 1, 4);
    expect(buffer.toString()).toBe('allo,');
  });

  it('should truncate the file with truncate()', async () => {
    await fs.writeFile(tempFilePath, 'Hello, World!');
    await realFile.open();
    await realFile.truncate(5);

    const content = await fs.readFile(tempFilePath, 'utf8');
    expect(content).toBe('Hello');
  });

  it('should return file stats with stat()', async () => {
    await fs.writeFile(tempFilePath, 'Hello, World!');
    await realFile.open();
    const stats = await realFile.stat();

    expect(stats).toHaveProperty('size');
    expect(stats.size).toBe(13); // "Hello, World!" length
  });
});
