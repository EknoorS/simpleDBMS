// @author Mats Vanhamel
// @date 2025-03-21

import bcrypt from 'bcryptjs';
import {
  Database,
  FLAGCOLLECTIONNAME,
  permissionSchemaKeys,
  TRANSACTION_ID_USERMANAGEMENT,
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
export const AUTHFIELDNAME = 'auths';
export const BITMAPFIELDNAME = 'bitmap';
export const DEFAULTPERMSFIELDNAME = 'default_collection_permissions';
const HASHEDPWNAME = 'password-hash';
const MAX_FLAGS = 8; // Temporary fix because import from simpledbms failed
const DEFAULTAUTHCONFIG: userAuth = { admin: false, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(false) };
const ADMINAUTHCONFIG: userAuth = { admin: true, collectionFlags: new Array<boolean>(MAX_FLAGS).fill(false) };
ADMINAUTHCONFIG.collectionFlags[0] = true;

// Helper functions
const createField = (name: string, value: Value): Field => ({ name, value }) as Field;
const createDocument = (...fields: Field[]): Document => {
  const result = new Map<string, Value>();
  fields.forEach((f) => result.set(f.name, f.value));
  return result;
};

export async function setupAuthCollections(db: Database, transactionID: number | undefined) {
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
  await createFlag(db, 'admin');
  await setDefaultCollectionPermission(db, 'admin', 'read', true);
  await setDefaultCollectionPermission(db, 'admin', 'write', true);
}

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
    await setupAuthCollections(db, transactionID);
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
  await db.commit(transactionID);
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

export async function setUserCollectionFlag(
  db: Database,
  username: string,
  flagID: number | string,
  activate: boolean,
  transactionID: number | undefined,
) {
  if (typeof flagID === 'string') {
    flagID = await flagNameToIndex(db, flagID);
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

const FLAG_NAME = 'flag_name';

export async function getAvailableFlags(db: Database): Promise<Set<string>> {
  const flagColl: Collection = (await db.getCollection(
    FLAGCOLLECTIONNAME,
    TRANSACTION_ID_USERMANAGEMENT,
  )) as Collection;
  const flags: Set<string> = new Set<string>();
  for (const flag of flagColl.documents) {
    const flagName = flag.get(FLAG_NAME);
    if (flagName !== undefined) flags.add(flagName as string);
  }
  return flags;
}

export async function getFlagsFromUser(db: Database, username: Value): Promise<Set<string>> {
  console.log(USERCOLLECTIONNAME, username, AUTHFIELDNAME, TRANSACTION_ID_USERMANAGEMENT);
  const userAuthBits = (await db.getField(
    USERCOLLECTIONNAME,
    username,
    AUTHFIELDNAME,
    TRANSACTION_ID_USERMANAGEMENT,
  )) as Field;
  const userAuths = decompressUserFlags(userAuthBits.value as string);
  const result = new Set<string>();
  let flagIndex = 0;
  for (const flag of userAuths.collectionFlags) {
    if (flag) {
      const flagField = (await db.getField(
        FLAGCOLLECTIONNAME,
        flagIndex,
        FLAG_NAME,
        TRANSACTION_ID_USERMANAGEMENT,
      )) as Field;
      result.add(flagField.value as string);
    }
    flagIndex++;
  }
  return result;
}

export async function createFlag(db: Database, flagName: string): Promise<boolean> {
  const flagColl = (await db.getCollection(FLAGCOLLECTIONNAME, TRANSACTION_ID_USERMANAGEMENT)) as Collection;
  if (flagColl.documents.size > MAX_FLAGS) {
    return false;
  }
  const flagBitmap = (
    (await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, TRANSACTION_ID_USERMANAGEMENT)) as Field
  ).value as string;
  const flagIndex = flagBitmap.indexOf('0');
  await db.createDocument(
    createDocument(createField('id', flagIndex), createField(FLAG_NAME, flagName)),
    FLAGCOLLECTIONNAME,
    TRANSACTION_ID_USERMANAGEMENT,
  );
  const newFlagBitmap = flagBitmap.substring(0, flagIndex) + '1' + flagBitmap.substring(flagIndex + 1);
  await db.changeFieldValue(
    FLAGCOLLECTIONNAME,
    BITMAPFIELDNAME,
    BITMAPFIELDNAME,
    newFlagBitmap,
    TRANSACTION_ID_USERMANAGEMENT,
  );

  for (const coll of await db.getCollectionNames()) {
    await db.setCollectionPermission(coll, flagIndex, 'valid', true);
  }
  await setDefaultCollectionPermission(db, flagIndex, 'valid', true);
  return true;
}

export async function deleteFlag(db: Database, flagName: string): Promise<void> {
  const flagIndex = await flagNameToIndex(db, flagName);
  await db.deleteDocument(flagIndex, FLAGCOLLECTIONNAME, TRANSACTION_ID_USERMANAGEMENT);
  const flagBitmap = (
    (await db.getField(FLAGCOLLECTIONNAME, BITMAPFIELDNAME, BITMAPFIELDNAME, TRANSACTION_ID_USERMANAGEMENT)) as Field
  ).value as string;
  const newFlagBitmap =
    flagBitmap.substring(0, flagIndex) +
    '0'.repeat(permissionSchemaKeys.length) +
    flagBitmap.substring(flagIndex + permissionSchemaKeys.length);
  await db.changeFieldValue(
    FLAGCOLLECTIONNAME,
    BITMAPFIELDNAME,
    BITMAPFIELDNAME,
    newFlagBitmap,
    TRANSACTION_ID_USERMANAGEMENT,
  );
  for (const coll of await db.getCollectionNames()) {
    await db.setCollectionPermission(coll, flagIndex, 'valid', false);
  }
  await setDefaultCollectionPermission(db, flagIndex, 'valid', false);

  const userColl = (await db.getCollection(USERCOLLECTIONNAME, TRANSACTION_ID_USERMANAGEMENT)) as Collection;
  for (const user of userColl.documents) {
    const username = user.get('id') as string;
    await setUserCollectionFlag(db, username, flagIndex, false, TRANSACTION_ID_USERMANAGEMENT);
  }
}

export async function setDefaultCollectionPermission(
  db: Database,
  flagID: number | string,
  permission: keyof CollectionPermissionSchema,
  activate: boolean,
) {
  if (typeof flagID === 'string') {
    flagID = await flagNameToIndex(db, flagID);
  }
  const defaultPerms: string = (
    (await db.getField(
      FLAGCOLLECTIONNAME,
      DEFAULTPERMSFIELDNAME,
      DEFAULTPERMSFIELDNAME,
      TRANSACTION_ID_USERMANAGEMENT,
    )) as Field
  ).value as string;

  const bitIndex = flagID * permissionSchemaKeys.length + permissionSchemaKeys.indexOf(permission);
  const newPerms = defaultPerms.substring(0, bitIndex) + (activate ? '1' : '0') + defaultPerms.substring(bitIndex + 1);
  await db.changeFieldValue(
    FLAGCOLLECTIONNAME,
    DEFAULTPERMSFIELDNAME,
    DEFAULTPERMSFIELDNAME,
    newPerms,
    TRANSACTION_ID_USERMANAGEMENT,
  );
}

export async function flagNameToIndex(db: Database, flagName: string): Promise<number> {
  const flagColl = await db.getCollection(FLAGCOLLECTIONNAME, TRANSACTION_ID_USERMANAGEMENT);
  if (flagColl === undefined) {
    throw new Error('Flag collection does not exist');
  }
  let flagIndex = undefined;
  for (const doc of flagColl.documents) {
    if (doc.get(FLAG_NAME) === flagName) {
      flagIndex = doc.get('id');
    }
  }
  if (flagIndex === undefined) throw new Error('Flag with that name does not exist');
  return flagIndex as number;
}
