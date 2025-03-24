// @author Mats Vanhamel
// @date 2025-03-21

import bcrypt from 'bcryptjs';
import { Database, type Collection, type Document, type Field, type Value } from '../simpledbms.mjs';

export type userAuth = { admin: boolean; collectionFlags: authFlags };
export type authFlags = Array<boolean>;
export type user = { username: string; passwordHash: string; auths: userAuth };
export type tokenPayload = { username: string; auths: string };
export const USERCOLLECTIONNAME = 'Users';
export const AUTHFIELDNAME = 'auths';
const HASHEDPWNAME = 'password-hash';
const MAX_FLAGS = 8; // Temporary fix because import from simpledbms failed
const DEFAULTAUTHCONFIG: userAuth = { admin: false, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(false) };
const ADMINAUTHCONFIG: userAuth = { admin: true, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(true) };

// Helper functions
const createField = (name: string, value: Value): Field => ({ name, value }) as Field;
const createDocument = (...fields: Field[]): Document => {
  const result = new Map<string, Value>();
  fields.forEach((f) => result.set(f.name, f.value));
  return result;
};

/**
 * Add new user to database collection USERCOLLECTIONNAME. User entry contains username, hashed password, and admin/read/write priviliges
 * By default a user only has read priviliges, however if there are not yet any users, the user becomes an Admin by default
 * @returns status code: 0: success, -1: username already exists
 */
export async function createUser(
  db: Database,
  username: string,
  password: string,
  transactionID: number | undefined,
  authConfig?: userAuth,
): Promise<number> {
  const passwordHash = await bcrypt.hash(password, 10);
  let auths: userAuth = DEFAULTAUTHCONFIG;

  if ((await db.getCollection(USERCOLLECTIONNAME, transactionID)) === undefined) {
    await db.createEmptyCollection(USERCOLLECTIONNAME, transactionID);
  }
  const userColl: Collection = (await db.getCollection(USERCOLLECTIONNAME, transactionID)) as Collection;
  if ((await db.getDocument(username, USERCOLLECTIONNAME, transactionID)) !== undefined) {
    return -1; // Username already exists
  }
  if (authConfig !== undefined) {
    auths = authConfig;
  } else if (userColl.documents.size === 0) {
    auths = ADMINAUTHCONFIG; // Make first user an admin
  }
  const userDoc = createDocument(
    createField('id', username),
    createField(HASHEDPWNAME, passwordHash),
    createField(AUTHFIELDNAME, compressUserFlags(auths)),
  );
  await db.createDocument(userDoc, USERCOLLECTIONNAME, transactionID);
  return 0;
}

/**
 * Check if user login is valid
 * @returns status code: 0: success, -1: username not in DB, -2: wrong password, -3: user collection undefined
 */
export async function validLogin(
  db: Database,
  username: string,
  password: string,
  transactionID: number | undefined,
): Promise<number> {
  const userColl = await db.getCollection(USERCOLLECTIONNAME, transactionID);
  if (userColl === undefined) {
    return -3;
  }
  const userDoc = await db.getDocument(username, USERCOLLECTIONNAME, transactionID);
  if (userDoc === undefined) {
    return -1;
  } else {
    const hashedPw = userDoc.get(HASHEDPWNAME);
    if (hashedPw === undefined) {
      throw new Error('User does not have a stored password');
    } else {
      if (await bcrypt.compare(password, hashedPw as string)) {
        return 0;
      } else {
        return -2;
      }
    }
  }
}

export function compressUserFlags(auths: userAuth): string {
  return (auths.admin ? '1' : '0') + auths.collectionFlags.map(Number).join('');
}

export function decompressUserFlags(auths: string): userAuth {
  return {
    admin: auths.substring(0, 1) === '1' ? true : false,
    collectionFlags: auths
      .substring(1)
      .split('')
      .map((char) => char === '1'),
  };
}

export async function setUserAdmin(db: Database, username: string, bool: boolean, transactionID: number | undefined) {
  const oldval = (await db.getField(USERCOLLECTIONNAME, username, AUTHFIELDNAME, transactionID))?.value as string;
  const oldvalDecod = decompressUserFlags(oldval);
  oldvalDecod.admin = bool;
  const newval = compressUserFlags(oldvalDecod);
  await db.changeFieldValue(USERCOLLECTIONNAME, username, AUTHFIELDNAME, newval, transactionID);
}

export async function setUserCollectionFlag(
  db: Database,
  username: string,
  flag: number,
  bool: boolean,
  transactionID: number | undefined,
) {
  if (!(flag >= 0 && flag < MAX_FLAGS)) {
    throw new Error('Invalid flag.');
  }
  const oldval = (await db.getField(USERCOLLECTIONNAME, username, AUTHFIELDNAME, transactionID))?.value as string;
  const oldvalDecod = decompressUserFlags(oldval);
  oldvalDecod.collectionFlags[flag] = bool;
  const newval = compressUserFlags(oldvalDecod);
  await db.changeFieldValue(USERCOLLECTIONNAME, username, AUTHFIELDNAME, newval, transactionID);
}
