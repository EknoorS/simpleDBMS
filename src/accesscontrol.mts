
export function compressFlags(flags: Array<Record<string, boolean>>): Buffer {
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
  return Buffer.from(byteArray);
}


  
