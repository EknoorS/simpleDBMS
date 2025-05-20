// @author Mats Vanhamel
// @date 2025-03-21

import { it, expect, describe, beforeEach } from 'vitest';
import { Database, FLAGCOLLECTIONNAME, MAX_FLAGS, type Field } from '../simpledbms.mjs';
import { MockFile } from '../file.mjs';
import {
  AUTHFIELDNAME,
  BITMAPFIELDNAME,
  bitStringToBuffer,
  compressFlags,
  compressUserFlags,
  createFlag,
  createUser,
  decompressFlags,
  decompressUserFlags,
  deleteFlag,
  flagNameToIndex,
  getAvailableFlags,
  getDefaultCollectionPermissions,
  getFlagsFromUser,
  HASHEDPWNAME,
  setDefaultCollectionPermission,
  setupAuthCollections,
  setUserAdmin,
  setUserCollectionFlag,
  USERCOLLECTIONNAME,
  validLogin,
  type userAuth,
} from './auth.mjs';

const setupDatabase = async () => {
  const dbFile = new MockFile();
  await dbFile.open();

  const database = await Database.open(dbFile);

  await setupAuthCollections(database);

  const transactionID = await database.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
  return { dbFile, database, transactionID };
};

const DEFAULTAUTHCONFIG: userAuth = { admin: false, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(false) };

describe('create users', () => {
  let db: Database;
  let transactionID: number | undefined;

  beforeEach(async () => {
    const setup = await setupDatabase();
    db = setup.database;
    transactionID = setup.transactionID;
  });

  it('valid user gets added', async () => {
    const status = await createUser(db, 'testuser', 'test123', transactionID);
    expect(status).toBe(0);
    expect(await db.getCollection(USERCOLLECTIONNAME, transactionID)).toBeDefined();
    const userDoc = await db.getDocument('testuser', USERCOLLECTIONNAME, transactionID);
    expect(userDoc).toBeDefined();
  });
  it('login cases', async () => {
    await createUser(db, 'testuser', 'test123', transactionID);
    expect(await validLogin(db, 'testuser', 'test123', transactionID)).toBe(0);
    expect(await validLogin(db, 'nonexistinguser', '123', transactionID)).toBe(-1);
    expect(await validLogin(db, 'testuser', 'wrongpassword', transactionID)).toBe(-2);
    await db.deleteField(USERCOLLECTIONNAME, 'testuser', HASHEDPWNAME, transactionID);
    await expect(validLogin(db, 'testuser', 'wrongpassword', transactionID)).rejects.toThrowError();
    await db.deleteCollection(USERCOLLECTIONNAME, transactionID);
    expect(await validLogin(db, 'testuser', 'wrongpassword', transactionID)).toBe(-3);
  });
  it('user already exists', async () => {
    await createUser(db, 'testuser', 'test123', transactionID);
    const status = await createUser(db, 'testuser', 'test123', transactionID);
    expect(status).toBe(-1);
  });
  it('(de)compress auth info', () => {
    const decomp = decompressUserFlags('1010101');
    expect(decomp).toEqual({ admin: true, collectionFlags: new Array<boolean>(false, true, false, true, false, true) });
    const comp = compressUserFlags({
      admin: true,
      collectionFlags: new Array<boolean>(false, true, false, true, false, true),
    });
    expect(comp).toEqual('1010101');
  });
  it('change user admin and collection flags', async () => {
    await createUser(db, 'testuser2', 'test123', transactionID, DEFAULTAUTHCONFIG);
    let userAuth = decompressUserFlags(
      (await db.getField(USERCOLLECTIONNAME, 'testuser2', AUTHFIELDNAME, transactionID))?.value as string,
    );
    expect(userAuth.admin).toBeFalsy();
    expect(userAuth.collectionFlags[0]).toBeFalsy();
    await setUserAdmin(db, 'testuser2', true, transactionID);
    userAuth = decompressUserFlags(
      (await db.getField(USERCOLLECTIONNAME, 'testuser2', AUTHFIELDNAME, transactionID))?.value as string,
    );
    expect(userAuth.admin).toBeTruthy();
    expect(userAuth.collectionFlags[0]).toBeFalsy();
    await setUserCollectionFlag(db, 'testuser2', 0, true, transactionID);
    userAuth = decompressUserFlags(
      (await db.getField(USERCOLLECTIONNAME, 'testuser2', AUTHFIELDNAME, transactionID))?.value as string,
    );
    expect(userAuth.admin).toBeTruthy();
    expect(userAuth.collectionFlags[0]).toBeTruthy();

    await expect(setUserCollectionFlag(db, 'testuser2', 100, true, transactionID)).rejects.toThrowError();
  });
});

describe('flag functions', () => {
  let db: Database;
  let transactionID: number | undefined;

  beforeEach(async () => {
    const setup = await setupDatabase();
    db = setup.database;
    transactionID = setup.transactionID;
  });

  it('user flag management normal operation', async () => {
    await createUser(db, 'testadmin', '123', transactionID);
    await createUser(db, 'testuser', '123', transactionID);
    let flagBitmap = ((await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, transactionID)) as Field)
      .value as string;
    expect(flagBitmap).toBe('1' + '0'.repeat(MAX_FLAGS - 1));
    let adminColls = await getFlagsFromUser(db, 'testadmin', transactionID);
    let userColls = await getFlagsFromUser(db, 'testuser', transactionID);
    expect(adminColls).toEqual(new Set<string>(['admin']));
    expect(userColls).toHaveLength(0);

    let availableFlags = await getAvailableFlags(db, transactionID);
    expect(availableFlags).toEqual(new Set<string>(['admin']));

    await createFlag(db, 'flag1', transactionID);
    flagBitmap = ((await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, transactionID)) as Field)
      .value as string;
    expect(flagBitmap).toBe('11' + '0'.repeat(MAX_FLAGS - 2));

    availableFlags = await getAvailableFlags(db, transactionID);
    expect(availableFlags).toEqual(new Set<string>(['admin', 'flag1']));

    await setUserCollectionFlag(db, 'testuser', 'flag1', true, transactionID);

    adminColls = await getFlagsFromUser(db, 'testadmin', transactionID);
    userColls = await getFlagsFromUser(db, 'testuser', transactionID);
    expect(adminColls).toEqual(new Set<string>(['admin']));
    expect(userColls).toEqual(new Set<string>(['flag1']));

    await db.createEmptyCollection('test', transactionID, undefined, true);

    let collFlags = await db.getCollectionPermissionsFlags('test');
    expect(
      collFlags[0].read &&
        collFlags[0].write &&
        collFlags[0].valid &&
        collFlags[1].valid &&
        !collFlags[1].read &&
        !collFlags[1].write,
    ).toBeTruthy();

    await db.setCollectionPermission('test', 'flag1', 'read', true, transactionID);
    collFlags = await db.getCollectionPermissionsFlags('test');
    expect(collFlags[1].read).toBeTruthy();
    await setDefaultCollectionPermission(db, 'flag1', 'write', true, transactionID);
    expect(await getDefaultCollectionPermissions(db, 'flag1', transactionID)).toEqual({
      valid: true,
      read: false,
      write: true,
    });

    await db.createEmptyCollection('test2', transactionID, undefined, true);
    const collFlags2 = await db.getCollectionPermissionsFlags('test2');
    expect(
      collFlags2[0].read &&
        collFlags2[0].write &&
        collFlags2[0].valid &&
        collFlags2[1].valid &&
        !collFlags2[1].read &&
        collFlags2[1].write,
    ).toBeTruthy();

    await deleteFlag(db, 'flag1', transactionID);
    userColls = await getFlagsFromUser(db, 'testuser', transactionID);
    expect(userColls).toEqual(new Set<string>([]));

    collFlags = await db.getCollectionPermissionsFlags('test');
    expect(collFlags[1].valid).toBeFalsy();
  });

  it('flag function errors', async () => {
    await createFlag(db, 'flag0', transactionID);
    await expect(createFlag(db, 'flag0', transactionID)).rejects.toThrowError();
    for (let i = 1; i < MAX_FLAGS - 1; i++) {
      await createFlag(db, 'flag' + i, transactionID);
    }
    await expect(createFlag(db, 'newflag', transactionID)).rejects.toThrowError();
  });

  it('flagname to index', async () => {
    await createFlag(db, 'flag0', transactionID);
    await createFlag(db, 'flag1', transactionID);
    expect(await flagNameToIndex(db, 'admin', transactionID)).toBe(0);
    expect(await flagNameToIndex(db, 'flag0', transactionID)).toBe(1);
    expect(await flagNameToIndex(db, 'flag1', transactionID)).toBe(2);
    await deleteFlag(db, 'flag0', transactionID);
    await createFlag(db, 'flag2', transactionID);
    expect(await flagNameToIndex(db, 'flag2', transactionID)).toBe(1);
    await expect(flagNameToIndex(db, 'flag0', transactionID)).rejects.toThrowError();
  });
});

describe('test flag (de)compression', () => {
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
