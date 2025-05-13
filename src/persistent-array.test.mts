// @author Petar Vitorac [GitHub Copilot]
// @date 2025-05-06

import { describe, it, expect, beforeEach } from 'vitest';
import { PersistentArray } from './persistent-array.mjs';
import { MockFile } from './file.mjs';
import { BLOCK_SIZE, PageTableFile } from './freeblockfile.mjs';

describe('PersistentArray', () => {
  let mockFile: MockFile;
  let pageTableFile: PageTableFile;
  let persistentArray: PersistentArray;

  beforeEach(async () => {
    mockFile = new MockFile();
    await mockFile.open();
    pageTableFile = await PageTableFile.open(mockFile);
    persistentArray = new PersistentArray(pageTableFile, 4);
    await persistentArray.init();
  });

  it('should initialize with length 0', () => {
    expect(persistentArray.getLength()).toBe(0);
  });

  it('should append elements and retrieve them correctly', async () => {
    await persistentArray.append(42);
    await persistentArray.append(84);

    expect(await persistentArray.get(0)).toBe(42);
    expect(await persistentArray.get(1)).toBe(84);
    expect(persistentArray.getLength()).toBe(2);
  });

  it('should pop elements and update length correctly', async () => {
    await persistentArray.append(42);
    await persistentArray.append(84);

    const poppedValue = await persistentArray.pop();
    expect(poppedValue).toBe(84);
    expect(persistentArray.getLength()).toBe(1);

    const poppedValue2 = await persistentArray.pop();
    expect(poppedValue2).toBe(42);
    expect(persistentArray.getLength()).toBe(0);
  });

  it('should expand storage when capacity is exceeded', async () => {
    for (let i = 0; i < BLOCK_SIZE; i++) {
      await persistentArray.append(i);
    }

    expect(persistentArray['allocated']).toBe(8);
  });

  it('should shrink storage when elements are removed', async () => {
    for (let i = 0; i < 10000; i++) {
      await persistentArray.append(i);
    }

    const initialAllocated = persistentArray['allocated'];

    for (let i = 0; i < 9990; i++) {
      await persistentArray.pop();
    }

    expect(persistentArray['allocated']).toBeLessThan(initialAllocated);
    expect(persistentArray.getLength()).toBe(10);
  });

  it('should persist data across instances', async () => {
    for (let i = 0; i < 10000; i++) {
      await persistentArray.append(i);
    }

    const newPersistentArray = new PersistentArray(pageTableFile, 4);
    await newPersistentArray.init();

    expect(await newPersistentArray.get(0)).toBe(0);
    expect(await newPersistentArray.get(1)).toBe(1);
    expect(newPersistentArray.getLength()).toBe(10000);
  });

  it('should throw an error when popping from an empty array', async () => {
    await expect(persistentArray.pop()).rejects.toThrow();
  });

  it('should handle large number of elements correctly', async () => {
    const largeNumber = 10000;

    for (let i = 0; i < largeNumber; i++) {
      await persistentArray.append(i);
    }

    expect(persistentArray.getLength()).toBe(largeNumber);

    for (let i = largeNumber - 1; i >= 0; i--) {
      const value = await persistentArray.pop();
      expect(value).toBe(i);
    }

    expect(persistentArray.getLength()).toBe(0);
  });
});
