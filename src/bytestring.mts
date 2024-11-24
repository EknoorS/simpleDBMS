// @author Mats Vanhamel
// @date 2024-11-11
/**
 * Immutable buffer type
 * To allow an additional non-mutating Buffer function, the string literal name of this function can be added inside Pick<>
 */
export type ByteString = Pick<
  Buffer,
  'readUInt32LE' | 'toString' | 'readDoubleLE' | 'indexOf' | 'subarray' | 'copy' | 'length'
>;
