// @author Vladislav Morozov
// @date 2024-12-2 nocheckin test

import type { ByteString } from './bytestring.mjs';
import type { VirtualAddress } from './freeblockfile.mjs';

declare const __brand: unique symbol;
type Brand<B> = { [__brand]: B };
/**
 * `Brand` is purely imaginary and only exists in the type checker.
 * Branded type lets you use the type you are branding like normal, but prevents you from putting wrong 'flavor' of T into a function.
 * If you know what you are doing you can use `T as BrandedT` or `DifferentlyBrandedT as T as BrandedT`
 * When returning branded type you have to use `as BrandedT`
 */
export type Branded<T, B> = T & Brand<B>;

export function pointerToBytes(value: VirtualAddress): ByteString {
  const b = Buffer.allocUnsafe(8);
  b.writeDoubleLE(value);
  return b as ByteString;
}

export function bytesToPointer(startBuffer: ByteString): VirtualAddress {
  return startBuffer.readDoubleLE();
}

/**
 * Usage:
 * const lock: AsyncLock = [];
 *
 * In async function:
 *  await lockAcquire(lock);
 *  problematic code ...
 *  lockRelease(lock);
 */
export type AsyncLock = (() => void)[]; // Fully released lock is just an empty array

const nothing = () => {};

export function lockAcquire(l: AsyncLock): Promise<void> {
  if (l.length === 0) {
    l.push(nothing);
    return undefined as unknown as Promise<void>;
  } else {
    return new Promise((res, _rej) => l.push(res));
  }
}

export function lockRelease(l: AsyncLock): void {
  l.pop()!(); // Error if released before aquirings
}
