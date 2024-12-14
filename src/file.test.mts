// @author ChatGPT [Rik Robben], Vladislav Morozov
// @date 2024-12-14

// Almost all code from ChatGPT.
import { describe, it, beforeEach, afterEach, expect } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { RealFile, MockFile } from './file.mjs';
const tempFilePath = path.join(__dirname, 'tempFile.test');

describe('RealFile', () => {
  let realFile: RealFile;

  beforeEach(() => {
    realFile = new RealFile(tempFilePath);
  });

  afterEach(async () => {
    try {
      await realFile.close();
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
    expect(realFile.isOpen()).toBe(true);
    expect(realFile).toHaveProperty('fileHandle');
  });

  it('should close an open file with close()', async () => {
    await realFile.create();
    await realFile.close();
    await expect(async () => await realFile.close()).rejects.toThrow(); // Ensure file is already closed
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

describe('MockFile', () => {
  const sectorSize = 512;
  let mockFile: MockFile;

  beforeEach(() => {
    mockFile = new MockFile(sectorSize);
  });

  it('should initialize with a specified sector size', () => {
    expect(mockFile.sectorSize).toBe(sectorSize);
  });

  it('should create a new file with create()', async () => {
    await mockFile.create();
    // No explicit output, just ensure no errors are thrown
  });

  it('should open a file with open()', async () => {
    await mockFile.open();
    // No explicit output, just ensure no errors are thrown
  });

  it('should close a file with close()', async () => {
    await mockFile.create();
    await mockFile.sync(); // Ensure no pending writes
    await expect(mockFile.close()).resolves.not.toThrow();
  });

  it('should throw when closing closed file close()', async () => {
    await mockFile.create();
    await mockFile.close();
    await expect(async () => await mockFile.close()).rejects.toThrow(); // Ensure file is already closed
  });

  it('should throw an error if closed without syncing', async () => {
    await mockFile.create();
    const buffer = Buffer.from('Test data');
    await mockFile.writev([buffer], 0);
    await expect(async () => await mockFile.close()).rejects.toThrow();
  });

  it('should sync pending writes to sectors with sync()', async () => {
    const buffer = Buffer.alloc(sectorSize, 'A');
    await mockFile.create();
    await mockFile.writev([buffer], 0);
    await mockFile.sync();
    // Verify sync clears pending writes without error
    await expect(mockFile.close()).resolves.not.toThrow();
  });

  it('should write a buffer to the file with write()', async () => {
    const buffer = Buffer.from('Hello, World!');
    await mockFile.create();
    await mockFile.write(buffer, 0, 2, 5);

    const readBuffer = Buffer.alloc(5);
    await mockFile.read(readBuffer, 0);
    expect(readBuffer.toString()).toBe('llo, ');
  });

  it('should write data to sectors with writev()', async () => {
    const buffer1 = Buffer.from('Hello');
    const buffer2 = Buffer.from(' World');
    await mockFile.create();
    await mockFile.writev([buffer1, buffer2], 0);

    const readBuffer = Buffer.alloc(11);
    await mockFile.read(readBuffer, 0);
    expect(readBuffer.toString()).toBe('Hello World');
  });

  it('should read data from sectors with read()', async () => {
    const buffer = Buffer.from('Hello World!');
    await mockFile.create();
    await mockFile.writev([buffer], 0);

    const readBuffer = Buffer.alloc(10, 'A');
    const expectedRes = Buffer.from('Allo WAAAA');
    await mockFile.read(readBuffer, 2, 1, 5);
    expect(readBuffer.equals(expectedRes)).toBe(true);
  });

  it('should truncate the file with truncate()', async () => {
    await mockFile.create();
    const initialBuffer = Buffer.alloc(sectorSize * 2, 'A');
    await mockFile.writev([initialBuffer], 0);
    await mockFile.truncate(sectorSize);

    const stat = await mockFile.stat();
    expect(stat.size).toBe(sectorSize);

    const truncatedBuffer = Buffer.alloc(sectorSize);
    await mockFile.read(truncatedBuffer, 0);
    expect(truncatedBuffer.toString()).toBe('A'.repeat(sectorSize));
  });

  it('should extend the file with truncate() when increasing size', async () => {
    await mockFile.create();
    await mockFile.truncate(sectorSize * 3);

    const stat = await mockFile.stat();
    expect(stat.size).toBe(sectorSize * 3);

    const extendedBuffer = Buffer.alloc(sectorSize);
    await mockFile.read(extendedBuffer, sectorSize * 2);
    expect(extendedBuffer.equals(Buffer.alloc(sectorSize))).toBe(true); // New sectors are zeroed
  });

  it('should retrieve file stats with stat()', async () => {
    await mockFile.create();
    await mockFile.truncate(sectorSize);
    const stat = await mockFile.stat();
    expect(stat).toHaveProperty('size', sectorSize);
  });
});

describe('MockFile crash behavior', () => {
  const sectorSize = 512;
  let mockFile: MockFile;

  beforeEach(() => {
    mockFile = new MockFile(sectorSize);
  });

  it('should retain only a subset of writes after a crash', async () => {
    await mockFile.create();

    // Write initial data to fill two sectors
    const initialData = Buffer.alloc(sectorSize, 'A');
    await mockFile.writev([initialData], 0);
    await mockFile.writev([initialData], sectorSize);
    await mockFile.sync();

    // Verify initial data is correctly written and synced
    const readBuffer = Buffer.alloc(sectorSize);
    await mockFile.read(readBuffer, 0);
    expect(readBuffer.equals(initialData)).toBe(true);
    await mockFile.read(readBuffer, sectorSize);
    expect(readBuffer.equals(initialData)).toBe(true);

    // Queue new writes without syncing
    const newData1 = Buffer.alloc(sectorSize, 'B');
    const newData2 = Buffer.alloc(sectorSize, 'C');
    await mockFile.writev([newData1], 0); // Write "B" to the first sector
    await mockFile.writev([newData2], sectorSize); // Write "C" to the second sector

    // Simulate a crash before sync
    mockFile.crash();
    await expect(async () => await mockFile.sync()).rejects.toThrow();

    // After crash, check if sectors contain initial or new data (or a mix)
    const sector1 = Buffer.alloc(sectorSize);
    const sector2 = Buffer.alloc(sectorSize);

    // Reopen file after crash
    await mockFile.open();

    // Read back each sector and check if it matches either the initial or new data
    await mockFile.read(sector1, 0);
    await mockFile.read(sector2, sectorSize);

    expect([initialData, newData1].some((buf) => buf.equals(sector1))).toBe(true);
    expect([initialData, newData2].some((buf) => buf.equals(sector2))).toBe(true);
  });
  it('should retain only a subset of writes after a crash (on write)', async () => {
    await mockFile.create();

    // Write initial data to fill two sectors
    const initialData = Buffer.alloc(sectorSize, 'A');
    await mockFile.writev([initialData], 0);
    await mockFile.writev([initialData], sectorSize);
    await mockFile.sync();

    // Verify initial data is correctly written and synced
    const readBuffer = Buffer.alloc(sectorSize);
    await mockFile.read(readBuffer, 0);
    expect(readBuffer.equals(initialData)).toBe(true);
    await mockFile.read(readBuffer, sectorSize);
    expect(readBuffer.equals(initialData)).toBe(true);

    // Queue new writes without syncing
    const newData1 = Buffer.alloc(sectorSize, 'B');
    const newData2 = Buffer.alloc(sectorSize, 'C');
    await mockFile.writev([newData1], 0); // Write "B" to the first sector
    await mockFile.writev([newData2], sectorSize); // Write "C" to the second sector

    // Simulate a crash before sync
    mockFile.crash(1);
    await expect(async () => await mockFile.writev([], 0)).rejects.toThrow();

    // After crash, check if sectors contain initial or new data (or a mix)
    const sector1 = Buffer.alloc(sectorSize);
    const sector2 = Buffer.alloc(sectorSize);

    // Reopen file after crash
    await mockFile.open();

    // Read back each sector and check if it matches either the initial or new data
    await mockFile.read(sector1, 0);
    await mockFile.read(sector2, sectorSize);

    expect([initialData, newData1].some((buf) => buf.equals(sector1))).toBe(true);
    expect([initialData, newData2].some((buf) => buf.equals(sector2))).toBe(true);
  });
});
