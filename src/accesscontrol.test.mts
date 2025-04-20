// @author: Mats Vanhamel
// @date: 2025-03-02

import { it, expect, describe } from 'vitest';
import { bitStringToBuffer, compressFlags, decompressFlags } from './accesscontrol.mjs';

type TestPermissionSchema_2bit = {
  valid: boolean;
  write: boolean;
};

type TestPermissionSchema_3bit = {
  valid: boolean;
  write: boolean;
  read: boolean;
};
type TestPermissionSchema_4bit = {
  valid: boolean;
  read: boolean;
  write: boolean;
  execute: boolean;
};

describe('test flag (de)compression', () => {
  const flag_2bit_1: TestPermissionSchema_2bit = { valid: true, write: false };
  const flag_2bit_2: TestPermissionSchema_2bit = { valid: true, write: true };
  const flag_2bit_invalid: TestPermissionSchema_2bit = { valid: false, write: false };
  const TestPermissionSchema_2bit_keys: (keyof TestPermissionSchema_2bit)[] = ['valid', 'write'];

  const flag_3bit_1: TestPermissionSchema_3bit = { valid: true, write: true, read: false };
  const flag_3bit_2: TestPermissionSchema_3bit = { valid: true, write: false, read: true };
  const flag_3bit_invalid: TestPermissionSchema_3bit = { valid: false, write: false, read: false };
  const TestPermissionSchema_3bit_keys: (keyof TestPermissionSchema_3bit)[] = ['valid', 'write', 'read'];

  const flag_4bit_1: TestPermissionSchema_4bit = { valid: true, read: true, write: false, execute: true };
  const flag_4bit_invalid: TestPermissionSchema_4bit = { valid: false, read: false, write: false, execute: false };
  const TestPermissionSchema_4bit_keys: (keyof TestPermissionSchema_4bit)[] = ['valid', 'read', 'write', 'execute'];

  it('One flag fitting in 1 byte', () => {
    const buf1 = compressFlags(new Array<TestPermissionSchema_2bit>(flag_2bit_2));
    expect(bufferToBinaryString(buf1)).toEqual('11000000');

    const decomp1 = decompressFlags<TestPermissionSchema_2bit>(buf1, TestPermissionSchema_2bit_keys);
    expect(decomp1).toEqual(
      new Array<TestPermissionSchema_2bit>(flag_2bit_2, flag_2bit_invalid, flag_2bit_invalid, flag_2bit_invalid),
    ); // zeros which fill out the byte get interpreted as invalid flags

    const buf2 = compressFlags(new Array<TestPermissionSchema_4bit>(flag_4bit_1));
    expect(bufferToBinaryString(buf2)).toEqual('11010000');

    const decomp2 = decompressFlags<TestPermissionSchema_4bit>(buf2, TestPermissionSchema_4bit_keys);
    expect(decomp2).toEqual(new Array<TestPermissionSchema_4bit>(flag_4bit_1, flag_4bit_invalid));
  });
  it('Flags filling 1 byte', () => {
    const buf1 = compressFlags(
      new Array<TestPermissionSchema_2bit>(flag_2bit_1, flag_2bit_2, flag_2bit_1, flag_2bit_2),
    );
    expect(bufferToBinaryString(buf1)).toEqual('10111011');

    const decomp1 = decompressFlags<TestPermissionSchema_2bit>(buf1, TestPermissionSchema_2bit_keys);
    expect(decomp1).toEqual(new Array<TestPermissionSchema_2bit>(flag_2bit_1, flag_2bit_2, flag_2bit_1, flag_2bit_2));

    const buf2 = compressFlags(new Array<TestPermissionSchema_4bit>(flag_4bit_1, flag_4bit_1));
    expect(bufferToBinaryString(buf2)).toEqual('11011101');

    const decomp2 = decompressFlags<TestPermissionSchema_4bit>(buf2, TestPermissionSchema_4bit_keys);
    expect(decomp2).toEqual(new Array<TestPermissionSchema_2bit>(flag_4bit_1, flag_4bit_1));
  });
  it('Flags taking up multiple bytes', () => {
    const buf1 = compressFlags(
      new Array<TestPermissionSchema_2bit>(flag_2bit_1, flag_2bit_2, flag_2bit_1, flag_2bit_2, flag_2bit_2),
    );
    expect(bufferToBinaryString(buf1)).toEqual('10111011 11000000');

    const decomp1 = decompressFlags<TestPermissionSchema_2bit>(buf1, TestPermissionSchema_2bit_keys);
    expect(decomp1).toEqual(
      new Array<TestPermissionSchema_2bit>(
        flag_2bit_1,
        flag_2bit_2,
        flag_2bit_1,
        flag_2bit_2,
        flag_2bit_2,
        flag_2bit_invalid,
        flag_2bit_invalid,
        flag_2bit_invalid,
      ),
    );

    const buf2 = compressFlags(new Array<TestPermissionSchema_2bit>(flag_4bit_1, flag_4bit_1, flag_4bit_1));
    expect(bufferToBinaryString(buf2)).toEqual('11011101 11010000');

    const decomp2 = decompressFlags<TestPermissionSchema_4bit>(buf2, TestPermissionSchema_4bit_keys);
    expect(decomp2).toEqual(
      new Array<TestPermissionSchema_2bit>(flag_4bit_1, flag_4bit_1, flag_4bit_1, flag_4bit_invalid),
    );
  });

  it('Uneven flags taking up multiple bytes', () => {
    const buf1 = compressFlags(new Array<TestPermissionSchema_3bit>(flag_3bit_1, flag_3bit_2, flag_3bit_2));
    expect(bufferToBinaryString(buf1)).toEqual('11010110 10000000');

    const decomp1 = decompressFlags<TestPermissionSchema_3bit>(buf1, TestPermissionSchema_3bit_keys);
    expect(decomp1).toEqual(
      new Array<TestPermissionSchema_3bit>(flag_3bit_1, flag_3bit_2, flag_3bit_2, flag_3bit_invalid, flag_3bit_invalid),
    );
  });

  it('Single flag with padding', () => {
    const buf1 = compressFlags(new Array<TestPermissionSchema_2bit>(flag_2bit_2), 2);
    expect(bufferToBinaryString(buf1)).toEqual('11000000 00000000');
  });

  it('Padding too small error', () => {
    expect(() => compressFlags(new Array<TestPermissionSchema_2bit>(flag_2bit_2), 0)).toThrowError();
  });

  it('Bit string to buffer', () => {
    const str1 = '0110011011111111';
    expect(bufferToBinaryString(bitStringToBuffer(str1))).toBe('01100110 11111111');
    const str2 = '01100110111111';
    expect(bufferToBinaryString(bitStringToBuffer(str2))).toBe('01100110 11111100');
  });
});

function bufferToBinaryString(buffer: Uint8Array | Buffer): string {
  return [...buffer].map((byte) => byte.toString(2).padStart(8, '0')).join(' ');
}
