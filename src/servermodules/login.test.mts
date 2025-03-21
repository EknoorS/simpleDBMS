// @author Mats Vanhamel
// @date 2024-02-23

import { it, expect, describe, beforeEach } from 'vitest';
import { Database, MAX_FLAGS } from '../simpledbms.mjs';
import { MockFile } from '../file.mjs';
import {
  AUTHFIELDNAME,
  compressUserFlags,
  createUser,
  decompressUserFlags,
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
  const transactionID = await database.startTransaction(new Set());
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
    expect(await validLogin(db, 'testuser', 'password', transactionID)).toBe(-3);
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
