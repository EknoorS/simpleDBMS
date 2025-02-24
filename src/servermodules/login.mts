// @author Mats Vanhamel
// @date 2024-02-23

import bcrypt from 'bcryptjs';
import { Database, type Collection, type Document, type Field, type Value } from '../simpledbms.mjs';

export type auths = { write: boolean; read: boolean; admin: boolean };
export type user = { username: string; passwordHash: string; auths: auths };
export type tokenPayload = { username: string; auths: auths };
export const USERCOLLECTIONNAME = 'Users';
const HASHEDPWNAME = 'password-hash';
const DEFAULTAUTHCONFIG: auths = { admin: false, read: true, write: false };
const ADMINAUTHCONFIG: auths = { admin: true, read: true, write: true };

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
  let auths: auths = DEFAULTAUTHCONFIG;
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
    createField('admin', auths.admin),
    createField('read', auths.read),
    createField('write', auths.write),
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
