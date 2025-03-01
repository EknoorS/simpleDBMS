import { it, expect, describe } from 'vitest';
import { compressFlags } from './accesscontrol.mjs';

type TestPermissionSchema1 = {
  valid: boolean;
  write: boolean;
};
type TestPermissionSchema2 = {
  valid: boolean;
  read: boolean;
  write: boolean;
  execute: boolean;
};

describe('test flag compression', () => {
  const flag1: TestPermissionSchema1 = { valid: false, write: false };
  const flag2: TestPermissionSchema1 = { valid: false, write: true };
  const flag3: TestPermissionSchema1 = { valid: true, write: false };
  const flag4: TestPermissionSchema1 = { valid: true, write: true };

  const flag5: TestPermissionSchema2 = { valid: false, read: true, write: false, execute: true };

  it('One flag fitting in 1 byte', () => {
    const buf1 = compressFlags(new Array<TestPermissionSchema1>(flag2));
    expect(bufferToBinaryString(buf1)).toEqual('01000000');

    const buf2 = compressFlags(new Array<TestPermissionSchema2>(flag5));
    expect(bufferToBinaryString(buf2)).toEqual('01010000');
  });
  it('Flags filling 1 byte', () => {
    const buf = compressFlags(new Array<TestPermissionSchema1>(flag1, flag2, flag3, flag4));
    expect(bufferToBinaryString(buf)).toEqual('00011011');

    const buf2 = compressFlags(new Array<TestPermissionSchema2>(flag5, flag5));
    expect(bufferToBinaryString(buf2)).toEqual('01010101');
  });
  it('Flags taking up multiple bytes', () => {
    const buf1 = compressFlags(new Array<TestPermissionSchema1>(flag1, flag2, flag3, flag4, flag2));
    expect(bufferToBinaryString(buf1)).toEqual('00011011 01000000');

    const buf2 = compressFlags(new Array<TestPermissionSchema1>(flag5, flag5, flag5));
    expect(bufferToBinaryString(buf2)).toEqual('01010101 01010000');
  });
});

function bufferToBinaryString(buffer: Uint8Array | Buffer): string {
  return [...buffer].map((byte) => byte.toString(2).padStart(8, '0')).join(' ');
}
