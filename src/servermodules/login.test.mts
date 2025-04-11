// @author Mats Vanhamel
// @date 2025-03-21

import { it, expect, describe, beforeEach } from 'vitest';
import {
  checkCollectionPermission,
  Database,
  FLAGCOLLECTIONNAME,
  MAX_FLAGS,
  TRANSACTION_ID_USERMANAGEMENT,
  type Field,
} from '../simpledbms.mjs';
import { MockFile } from '../file.mjs';
import {
  AUTHFIELDNAME,
  BITMAPFIELDNAME,
  compressUserFlags,
  createFlag,
  createUser,
  decompressUserFlags,
  deleteFlag,
  getAvailableFlags,
  getFlagsFromUser,
  setDefaultCollectionPermission,
  setupAuthCollections,
  setUserAdmin,
  setUserCollectionFlag,
  USERCOLLECTIONNAME,
  validLogin,
  type userAuth,
} from './login.mjs';

const setupDatabase = async () => {
  const dbFile = new MockFile();
  await dbFile.open();

  const database = await Database.open(dbFile);

  const setupTransactionID = await database.startTransaction(new Set([]));
  await setupAuthCollections(database, setupTransactionID);
  await database.commit(setupTransactionID);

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
  it('valid login cases', async () => {
    await createUser(db, 'testuser', 'test123', transactionID);
    expect(await validLogin(db, 'testuser', 'test123', transactionID)).toBe(0);
    expect(await validLogin(db, 'nonexistinguser', '123', transactionID)).toBe(-1);
    expect(await validLogin(db, 'testuser', 'wrongpassword', transactionID)).toBe(-2);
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

  it('user flag management', async () => {
    await createUser(db, 'testadmin', '123', transactionID);
    await createUser(db, 'testuser', '123', transactionID);
    let flagBitmap = (
      (await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, TRANSACTION_ID_USERMANAGEMENT)) as Field
    ).value as string;
    expect(flagBitmap).toBe('1' + '0'.repeat(MAX_FLAGS - 1));
    let adminColls = await getFlagsFromUser(db, 'testadmin');
    let userColls = await getFlagsFromUser(db, 'testuser');
    expect(adminColls).toEqual(new Set<string>(['admin']));
    expect(userColls).toHaveLength(0);

    let availableFlags = await getAvailableFlags(db);
    expect(availableFlags).toEqual(new Set<string>(['admin']));

    await createFlag(db, 'flag1');
    flagBitmap = (
      (await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, TRANSACTION_ID_USERMANAGEMENT)) as Field
    ).value as string;
    expect(flagBitmap).toBe('11' + '0'.repeat(MAX_FLAGS - 2));

    availableFlags = await getAvailableFlags(db);
    expect(availableFlags).toEqual(new Set<string>(['admin', 'flag1']));

    await setUserCollectionFlag(db, 'testuser', 'flag1', true, transactionID);

    adminColls = await getFlagsFromUser(db, 'testadmin');
    userColls = await getFlagsFromUser(db, 'testuser');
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

    await db.setCollectionPermission('test', 'flag1', 'read', true);
    collFlags = await db.getCollectionPermissionsFlags('test');
    expect(collFlags[1].read).toBeTruthy();
    await setDefaultCollectionPermission(db, 'flag1', 'write', true);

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

    await deleteFlag(db, 'flag1');
    userColls = await getFlagsFromUser(db, 'testuser');
    expect(userColls).toEqual(new Set<string>([]));

    collFlags = await db.getCollectionPermissionsFlags('test');
    expect(collFlags[1].valid).toBeFalsy();
  });
});
