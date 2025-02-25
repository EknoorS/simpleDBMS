// @author Mats Vanhamel
// @date 2024-02-23

import { it, expect, describe } from 'vitest';
import { Database } from '../simpledbms.mjs';
import { MockFile } from '../file.mjs';
import { createUser, USERCOLLECTIONNAME } from './login.mjs';

const setupDatabase = async () => {
  const dbFile = new MockFile();
  await dbFile.open();
  const database = await Database.open(dbFile);
  return { dbFile, database };
};

describe('create users', async () => {
  const setup = await setupDatabase();
  const db = setup.database;
  it('valid user gets added', async () => {
    await createUser(db, 'testuser', 'test123');
    expect(await db.getCollection(USERCOLLECTIONNAME)).toBeDefined();
    const userDoc = await db.getDocument('testuser', USERCOLLECTIONNAME);
    expect(userDoc).toBeDefined();
  });
});
