// @author Mats Vanhamel
// @date 2024-02-23

import bcrypt from 'bcryptjs';
import { Database, MAX_FLAGS, type Collection, type Document, type Field, type Value } from '../simpledbms.mjs';

export type authFlags = Array<boolean>;
export type user = { username: string; passwordHash: string; auths: authFlags };
export type tokenPayload = { username: string; auths: authFlags };
export const USERCOLLECTIONNAME = 'Users';
const HASHEDPWNAME = 'password-hash';
const DEFAULTAUTHCONFIG: authFlags = new Array<boolean>(MAX_FLAGS).fill(false);
const ADMINAUTHCONFIG: authFlags = new Array<boolean>(MAX_FLAGS).fill(false);
ADMINAUTHCONFIG[0] = true;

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
export async function createUser(db: Database, username: string, password: string): Promise<number> {
  const passwordHash = await bcrypt.hash(password, 10);
  let auths: authFlags = DEFAULTAUTHCONFIG;
  if ((await db.getCollection(USERCOLLECTIONNAME)) === undefined) {
    await db.createEmptyCollection(USERCOLLECTIONNAME);
  }
  const userColl: Collection = (await db.getCollection(USERCOLLECTIONNAME)) as Collection;
  if ((await db.getDocument(username, USERCOLLECTIONNAME)) !== undefined) {
    return -1; // Username already exists
  }
  if (userColl.documents.size === 0) {
    auths = ADMINAUTHCONFIG; // Make first user an admin
  }
  const userDoc = createDocument(
    createField('id', username),
    createField(HASHEDPWNAME, passwordHash),
    createField('flags', compressUserFlags(auths))
  );
  await db.createDocument(userDoc, USERCOLLECTIONNAME);
  return 0;
}

/**
 * Check if user login is valid
 * @returns status code: 0: success, -1: username not in DB, -2: wrong password, -3: user collection undefined
 */
export async function validLogin(db: Database, username: string, password: string): Promise<number> {
  if ((await db.getCollection(USERCOLLECTIONNAME)) === undefined) {
    return -3;
  }
  const userDoc = await db.getDocument(username, USERCOLLECTIONNAME);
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

function compressUserFlags(auths: authFlags): string {
  return auths.map(Number).join("");
}

export function decompressUserFlags(auths: string): authFlags {
  return auths.split("").map((char) => char === "1");
}

