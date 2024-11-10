// @author Mats Vanhamel
// @date 
/**
 * Immutable buffer type
 * To allow an additional non-mutating Buffer function, the string literal name of this function can be added inside Pick<>
 */
export type ByteString = Pick<Buffer, 'readUInt32LE' | 'toString'>;
