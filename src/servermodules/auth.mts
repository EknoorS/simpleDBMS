// @author Mats Vanhamel
// @date 2025-03-21

import bcrypt from 'bcryptjs';
import {
  Database,
  FLAGCOLLECTIONNAME,
  permissionSchemaKeys,
  type Collection,
  type CollectionPermissionSchema,
  type Document,
  type Field,
  type Value,
} from '../simpledbms.mjs';

export type userAuth = { admin: boolean; collectionFlags: authFlags };
export type authFlags = Array<boolean>;
export type user = { username: string; passwordHash: string; auths: userAuth };
export type tokenPayload = { username: string; auths: string };
export const USERCOLLECTIONNAME = 'Users';
export const AUTHFIELDNAME = '_auths';
export const BITMAPFIELDNAME = 'bitmap';
export const DEFAULTPERMSFIELDNAME = 'default_collection_permissions';
export const FLAG_NAME = 'flag_name';
export const HASHEDPWNAME = 'password-hash';
const MAX_FLAGS = 8; // Temporary fix because import from simpledbms failed
const DEFAULTAUTHCONFIG: userAuth = { admin: false, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(false) };
const ADMINAUTHCONFIG: userAuth = { admin: true, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(false) };
ADMINAUTHCONFIG.collectionFlags[0] = true;

// Helper function to create fields and documents
const createField = (name: string, value: Value): Field => ({ name, value }) as Field;
const createDocument = (...fields: Field[]): Document => {
  const result = new Map<string, Value>();
  fields.forEach((f) => result.set(f.name, f.value));
  return result;
};

/**
 * Creates the empty USERCOLLECTIONNAME and FLAGCOLLECTIONNAME collections in the database.
 * Creates a standard admin flag with read/write permissions for all collections.
 * @param db Database instance
 */
export async function setupAuthCollections(db: Database) {
  const transactionID = await db.startTransaction(new Set([]));
  await db.createEmptyCollection(USERCOLLECTIONNAME, transactionID, undefined, false);
  await db.createEmptyCollection(FLAGCOLLECTIONNAME, transactionID, undefined, false);

  await db.createDocument(
    createDocument(createField('id', BITMAPFIELDNAME), createField(BITMAPFIELDNAME, '0'.repeat(MAX_FLAGS))),
    FLAGCOLLECTIONNAME,
    transactionID,
  );

  const defaultPerms = '0'.repeat(MAX_FLAGS * permissionSchemaKeys.length);
  await db.createDocument(
    createDocument(createField('id', DEFAULTPERMSFIELDNAME), createField(DEFAULTPERMSFIELDNAME, defaultPerms)),
    FLAGCOLLECTIONNAME,
    transactionID,
  );

  await createFlag(db, 'admin', transactionID);
  await setDefaultCollectionPermission(db, 'admin', 'read', true, transactionID);
  await setDefaultCollectionPermission(db, 'admin', 'write', true, transactionID);
  await db.setCollectionPermission(USERCOLLECTIONNAME, 'admin', 'read', true, transactionID);
  await db.setCollectionPermission(USERCOLLECTIONNAME, 'admin', 'write', true, transactionID);
  await db.setCollectionPermission(FLAGCOLLECTIONNAME, 'admin', 'read', true, transactionID);
  await db.setCollectionPermission(FLAGCOLLECTIONNAME, 'admin', 'write', true, transactionID);
  await db.commit(transactionID);
}

/**
 * Add new user to database collection USERCOLLECTIONNAME. User entry contains username, hashed password, and admin/read/write priviliges
 * The first user is made an admin according to ADMINAUTHCONFIG, all other users are made according to DEFAULTAUTHCONFIG or the provided authConfig
 * @returns status code: 0: success, -1: username already exists
 * @param db Database instance
 * @param username Username of the new user
 * @param password Password of the new user
 * @param transactionID Transaction ID of the current transaction
 * @param authConfig Optional userAuth object to set custom permissions for the user, if not set, DEFAULTAUTHCONFIG is used if the user is not the first user
 * otherwise ADMINAUTHCONFIG is used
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
 * @param db Database instance
 * @param username Username of the user
 * @param password Password of the user
 * @param transactionID Transaction ID of the current transaction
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

/**
 * Set user admin status
 * @param db Database instance
 * @param username Username of the user
 * @param activate true to make the user an admin, false to remove admin status
 * @param transactionID Transaction ID of the current transaction
 */
export async function setUserAdmin(
  db: Database,
  username: string,
  activate: boolean,
  transactionID: number | undefined,
) {
  const oldval = (await db.getField(USERCOLLECTIONNAME, username, AUTHFIELDNAME, transactionID))?.value as string;
  const oldvalDecod = decompressUserFlags(oldval);
  oldvalDecod.admin = activate;
  const newval = compressUserFlags(oldvalDecod);
  await db.changeFieldValue(USERCOLLECTIONNAME, username, AUTHFIELDNAME, newval, transactionID);
}

/**
 * Give or take away a collection flag from a user
 * @param db Database instance
 * @param username Username of the user
 * @param flagID ID or string name of the flag which is to be set
 * @param activate true to set the flag, false to unset the flag
 * @param transactionID Transaction ID of the current transaction
 */
export async function setUserCollectionFlag(
  db: Database,
  username: string,
  flagID: number | string,
  activate: boolean,
  transactionID: number | undefined,
) {
  if (typeof flagID === 'string') {
    flagID = await flagNameToIndex(db, flagID, transactionID);
  }
  if (!(flagID >= 0 && flagID < MAX_FLAGS)) {
    throw new Error('Invalid flag.');
  }

  const oldval = (await db.getField(USERCOLLECTIONNAME, username, AUTHFIELDNAME, transactionID))?.value as string;
  const oldvalDecod = decompressUserFlags(oldval);
  oldvalDecod.collectionFlags[flagID] = activate;
  const newval = compressUserFlags(oldvalDecod);
  await db.changeFieldValue(USERCOLLECTIONNAME, username, AUTHFIELDNAME, newval, transactionID);
}

/**
 * Get the set of all available flags in the database
 * @param db Database instance
 * @param transactionID Transaction ID of the current transaction
 * @returns A set of the string names of all available flags in the database
 */
export async function getAvailableFlags(db: Database, transactionID: number | undefined): Promise<Set<string>> {
  const flagColl: Collection = (await db.getCollection(FLAGCOLLECTIONNAME, transactionID)) as Collection;
  const flags: Set<string> = new Set<string>();
  for (const flag of flagColl.documents) {
    const flagName = flag.get(FLAG_NAME);
    if (flagName !== undefined) flags.add(flagName as string);
  }
  return flags;
}

/**
 * Get the set of all flags for a user
 * @param db Database instance
 * @param username Username of the user
 * @param transactionID Transaction ID of the current transaction
 * @returns A set of the string names of all activated flags for the user
 */
export async function getFlagsFromUser(
  db: Database,
  username: Value,
  transactionID: number | undefined,
): Promise<Set<string>> {
  const userAuthBits = (await db.getField(USERCOLLECTIONNAME, username, AUTHFIELDNAME, transactionID)) as Field;
  const userAuths = decompressUserFlags(userAuthBits.value as string);
  const result = new Set<string>();
  let flagIndex = 0;
  for (const flag of userAuths.collectionFlags) {
    if (flag) {
      const flagField = (await db.getField(FLAGCOLLECTIONNAME, flagIndex, FLAG_NAME, transactionID)) as Field;
      result.add(flagField.value as string);
    }
    flagIndex++;
  }
  return result;
}

/**
 * Create a new flag in the database
 * @param db Database instance
 * @param flagName Name of the flag to be created
 * @param transactionID Transaction ID of the current transaction
 */
export async function createFlag(db: Database, flagName: string, transactionID: number | undefined) {
  const flagNames = await getAvailableFlags(db, transactionID);
  if (flagNames.has(flagName)) {
    throw new Error('Flag with that name already exists');
  }
  if (flagNames.size >= MAX_FLAGS) {
    throw new Error('Flag limit exceeded');
  }
  const flagBitmap = ((await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, transactionID)) as Field)
    .value as string;
  const flagIndex = flagBitmap.indexOf('0');
  await db.createDocument(
    createDocument(createField('id', flagIndex), createField(FLAG_NAME, flagName)),
    FLAGCOLLECTIONNAME,
    transactionID,
  );
  const newFlagBitmap = flagBitmap.substring(0, flagIndex) + '1' + flagBitmap.substring(flagIndex + 1);
  await db.changeFieldValue(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, newFlagBitmap, transactionID);

  for (const coll of await db.getCollectionNames()) {
    await db.setCollectionPermission(coll, flagIndex, 'valid', true, transactionID);
  }
  await setDefaultCollectionPermission(db, flagIndex, 'valid', true, transactionID);
}

/**
 * Delete a flag from the database
 * @param db Database instance
 * @param flagName Name of the flag to be deleted
 * @param transactionID Transaction ID of the current transaction
 */
export async function deleteFlag(db: Database, flagName: string, transactionID: number | undefined): Promise<void> {
  const flagIndex = await flagNameToIndex(db, flagName, transactionID);
  await db.deleteDocument(flagIndex, FLAGCOLLECTIONNAME, transactionID);
  const flagBitmap = ((await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, transactionID)) as Field)
    .value as string;
  const newFlagBitmap =
    flagBitmap.substring(0, flagIndex) +
    '0'.repeat(permissionSchemaKeys.length) +
    flagBitmap.substring(flagIndex + permissionSchemaKeys.length);
  await db.changeFieldValue(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, newFlagBitmap, transactionID);

  const userColl = (await db.getCollection(USERCOLLECTIONNAME, transactionID)) as Collection;
  for (const user of userColl.documents) {
    const username = user.get('id') as string;
    await setUserCollectionFlag(db, username, flagIndex, false, transactionID);
  }
  for (const coll of await db.getCollectionNames()) {
    await db.setCollectionPermission(coll, flagIndex, 'valid', false, transactionID);
  }
  await setDefaultCollectionPermission(db, flagIndex, 'valid', false, transactionID);
}

/**
 * Set the default permissions for a flag for a newly created collection in the database
 * @param db Database instance
 * @param flagID ID or string name of the flag to set default permissions for
 * @param permission The permission to set (read, write, valid)
 * @param activate true to set the permission, false to unset the permission
 * @param transactionID Transaction ID of the current transaction
 */
export async function setDefaultCollectionPermission(
  db: Database,
  flagID: number | string,
  permission: keyof CollectionPermissionSchema,
  activate: boolean,
  transactionID: number | undefined,
) {
  if (typeof flagID === 'string') {
    flagID = await flagNameToIndex(db, flagID, transactionID);
  }
  const defaultPerms: string = (
    (await db.getField(FLAGCOLLECTIONNAME, DEFAULTPERMSFIELDNAME, DEFAULTPERMSFIELDNAME, transactionID)) as Field
  ).value as string;

  const bitIndex = flagID * permissionSchemaKeys.length + permissionSchemaKeys.indexOf(permission);
  const newPerms = defaultPerms.substring(0, bitIndex) + (activate ? '1' : '0') + defaultPerms.substring(bitIndex + 1);
  await db.changeFieldValue(FLAGCOLLECTIONNAME, DEFAULTPERMSFIELDNAME, DEFAULTPERMSFIELDNAME, newPerms, transactionID);
}

/**
 * Get the default valid/read/write permissions for a flag for a newly created collection in the database
 * @param db Database instance
 * @param flagID ID or string name of the flag to get permissions from
 * @param transactionID Transaction ID of the current transaction
 */
export async function getDefaultCollectionPermissions(
  db: Database,
  flagID: number | string,
  transactionID: number | undefined,
): Promise<CollectionPermissionSchema> {
  if (typeof flagID === 'string') {
    flagID = await flagNameToIndex(db, flagID, transactionID);
  }
  const defaultPerms: string = (
    (await db.getField(FLAGCOLLECTIONNAME, DEFAULTPERMSFIELDNAME, DEFAULTPERMSFIELDNAME, transactionID)) as Field
  ).value as string;

  return {
    valid: defaultPerms[flagID * permissionSchemaKeys.length + 0] === '1',
    write: defaultPerms[flagID * permissionSchemaKeys.length + 1] === '1',
    read: defaultPerms[flagID * permissionSchemaKeys.length + 2] === '1',
  };
}

/**
 * Convert string name of a flag to its index in the database
 * @param db Database instance
 * @param flagName String name of the flag to convert
 * @param transactionID Transaction ID of the current transaction
 * @returns The index of the flag in the database
 */
export async function flagNameToIndex(
  db: Database,
  flagName: string,
  transactionID: number | undefined,
): Promise<number> {
  const flagColl = (await db.getCollection(FLAGCOLLECTIONNAME, transactionID)) as Collection;
  let flagIndex = undefined;
  for (const doc of flagColl.documents) {
    if (doc.get(FLAG_NAME) === flagName) {
      flagIndex = doc.get('id');
    }
  }
  if (flagIndex === undefined) throw new Error('Flag with that name does not exist');
  return flagIndex as number;
}

/**
 * Compresses the userAuth object into a string representation for storage in the database.
 * The first character indicates if the user is an admin (1) or not (0).
 * The rest of the string is a binary representation of the collectionFlags array.
 * Each boolean in the array is represented as a 1 (true) or 0 (false).
 * Eg. { admin: true, collectionFlags: [true, false, true] } -> '1101'
 * @param auths userAuth object to be compressed
 * @returns compressed string representation of the userAuth object
 */
export function compressUserFlags(auths: userAuth): string {
  return (auths.admin ? '1' : '0') + auths.collectionFlags.map(Number).join('');
}

/**
 * Decompresses a compressed auth string into a userAuth object.
 * Eg. { admin: true, collectionFlags: [true, false, true] } -> '1101'
 * @param auths compressed string representation of the userAuth object
 * @returns decompressed userAuth object
 */
export function decompressUserFlags(auths: string): userAuth {
  return {
    admin: auths.substring(0, 1) === '1' ? true : false,
    collectionFlags: auths
      .substring(1)
      .split('')
      .map((char) => char === '1'),
  };
}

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
