// @author Mats Vanhamel
// @date 2024-11-18
/**
 * Immutable buffer type
 * To allow an additional non-mutating Buffer function, the string literal name of this function can be added inside Pick<>
 */
export type ByteString = Pick<
  Buffer,
  | 'readUInt32LE'
  | 'toString'
  | 'copy'
  | 'length'
  | 'readDoubleLE'
  | 'readInt32LE'
  | 'indexOf'
  | 'readUIntLE'
  | 'readBigInt64BE'
> & {
  subarray: (start?: number, end?: number) => ByteString;
  [index: number]: number;
};
