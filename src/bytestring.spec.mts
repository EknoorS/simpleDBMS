// @author Mats Vanhamel
// @date 2024-11-9

import { it, expect, describe } from 'vitest';
import type { ByteString } from './bytestring.mjs';

describe('Immutable Bytestring', () => {
    it('UInt32LE can be read from ByteString', () => {
        const byteStr = Buffer.from([0x12, 0x34, 0x56, 0x78]) as ByteString;
        expect(byteStr.readUInt32LE().toString(16)).toEqual("78563412");
    });
    it('ByteString can be converted to string', () => {
        const byteStr = Buffer.from("Hello") as ByteString;
        expect(byteStr.toString()).toEqual("Hello");
    });
    /*
    All functions which are not specificied inside the ByteString type will give a linting error when called.
    This can not be formally tested.
    */
  });