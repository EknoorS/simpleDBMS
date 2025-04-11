// @author: Mats Vanhamel
// @date: 2025-03-02

export function compressFlags(flags: Array<Record<string, boolean>>, size_pad?: number): Buffer {
  let cnt = 0;
  let byte = 0;
  const byteArray: number[] = [];

  for (const flag of flags) {
    for (const [_perm, bool] of Object.entries(flag)) {
      if (cnt === 8) {
        byteArray.push(byte);
        cnt = 0;
        byte = 0;
      }
      byte |= (bool ? 1 : 0) << (7 - cnt);
      cnt++;
    }
  }
  byteArray.push(byte);
  if (size_pad !== undefined) {
    if (size_pad < byteArray.length) {
      throw new Error("Can't pad flag buffer to less bytes than needed for flags");
    }
    const padByte = 0;
    while (size_pad > byteArray.length) {
      byteArray.push(padByte);
    }
  }
  return Buffer.from(byteArray);
}

export function decompressFlags<T extends Record<string, boolean>>(buf: Buffer, keys: Array<keyof T>): Array<T> {
  const res: Array<T> = new Array<T>();

  let flag_index = 0;
  let bitcount = 0;

  let buf_index = 0;
  let byte = buf.at(buf_index);

  let flag: Partial<Record<keyof T, boolean>> = {};
  while (buf_index < buf.length) {
    if (bitcount === 8) {
      buf_index++;
      byte = buf.at(buf_index);
      bitcount = 0;
    }
    if (flag_index === keys.length) {
      res.push(flag as T);
      flag = {};
      flag_index = 0;
    } else {
      const bitmask = 1 << (7 - bitcount);
      flag[keys.at(flag_index) as keyof T] = (byte as number) & bitmask ? true : false;
      bitcount++;
      flag_index++;
    }
  }

  return res;
}

export function bitStringToBuffer(bitStr: string): Buffer {
  const padded = bitStr.padEnd(Math.ceil(bitStr.length / 8) * 8, '0');
  const byteCount = padded.length / 8;

  const bytes = new Uint8Array(byteCount);

  for (let i = 0; i < byteCount; i++) {
    const byteStr = padded.slice(i * 8, (i + 1) * 8);
    bytes[i] = parseInt(byteStr, 2);
  }

  return Buffer.from(bytes);
}

