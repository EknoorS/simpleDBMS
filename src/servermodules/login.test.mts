// @author Mats Vanhamel
// @date 2024-12-15

import { it, expect, describe } from 'vitest';
import { Database } from '../simpledbms.mjs';
import { MockFile } from '../file.mjs';
import { createUser } from './login.mjs';

// Helper functions
// const createField = (name: string, value: Value): Field => ({ name, value }) as Field;
// const createDocument = (...fields: Field[]): Document => {
//   const result = new Map<string, Value>();
//   fields.forEach((f) => result.set(f.name, f.value));
//   return result;
// };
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
    expect(await db.getCollection('Users')).toBeDefined();
    const userDoc = await db.getDocument('testuser', 'Users');
    expect(userDoc).toBeDefined();
  });
});
