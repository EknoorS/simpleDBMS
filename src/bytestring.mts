// @author Mats Vanhamel
// @date 2024-11-11

import type { Branded } from './utils.mjs';

/**
 * Immutable buffer type
 * To allow an additional non-mutating Buffer function, the string literal name of this function can be added inside Pick<>
 */
export type ByteString = Branded<Buffer, 'ByteString'>;
