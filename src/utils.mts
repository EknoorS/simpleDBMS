// @author Vladislav Morozov
// @date 2024-10-21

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
  return startBuffer.subarray(0, 8).readDoubleLE();
}
