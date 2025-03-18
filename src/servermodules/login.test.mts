// @author Mats Vanhamel
// @date 2024-02-23

import { it, expect, describe } from 'vitest';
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
  type userAuth,
} from './login.mjs';

const setupDatabase = async () => {
  const dbFile = new MockFile();
  await dbFile.open();
  const database = await Database.open(dbFile);
  return { dbFile, database };
};

const DEFAULTAUTHCONFIG: userAuth = { admin: false, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(false) };

describe('create users', async () => {
  const setup = await setupDatabase();
  const db = setup.database;
  it('valid user gets added', async () => {
    await createUser(db, 'testuser', 'test123');
    expect(await db.getCollection(USERCOLLECTIONNAME)).toBeDefined();
    const userDoc = await db.getDocument('testuser', USERCOLLECTIONNAME);
    expect(userDoc).toBeDefined();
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
    await createUser(db, 'testuser2', 'test123', DEFAULTAUTHCONFIG);
    let userAuth = decompressUserFlags(
      (await db.getField(USERCOLLECTIONNAME, 'testuser2', AUTHFIELDNAME))?.value as string,
    );
    expect(userAuth.admin).toBeFalsy();
    expect(userAuth.collectionFlags[0]).toBeFalsy();
    await setUserAdmin(db, 'testuser2', true);
    userAuth = decompressUserFlags((await db.getField(USERCOLLECTIONNAME, 'testuser2', AUTHFIELDNAME))?.value as string);
    expect(userAuth.admin).toBeTruthy();
    expect(userAuth.collectionFlags[0]).toBeFalsy();
    await setUserCollectionFlag(db, 'testuser2', 0, true);
    userAuth = decompressUserFlags((await db.getField(USERCOLLECTIONNAME, 'testuser2', AUTHFIELDNAME))?.value as string);
    expect(userAuth.admin).toBeTruthy();
    expect(userAuth.collectionFlags[0]).toBeTruthy();
  });
});
