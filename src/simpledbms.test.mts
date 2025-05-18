// @author Ward Van Nuffelen, Ilias Deschuyter, Rik Robben, Mats Vanhamel
// @date 2025-5-17

import { assert, beforeEach, describe, expect, test } from 'vitest';
import {
  checkCollectionPermission,
  Database,
  MAX_FLAGS,
  MAXIMUM_LENGTH_COLLECTION_NAME,
  MAXIMUM_LENGTH_FIELD_NAME,
  MAXIMUM_LENGTH_FIELD_VALUE,
  type Document,
  type Field,
  type CollectionPermissionSchema,
  type Value,
} from './simpledbms.mjs';
import { MockFile, RealFile } from './file.mjs';
import { PageTableFile } from './freeblockfile.mjs';
import path from 'node:path';

// Helper functions
const createField = (name: string, value: Value): Field => ({ name, value }) as Field;
const createDocument = (...fields: Field[]): Document => {
  const result = new Map<string, Value>();
  fields.forEach((f) => result.set(f.name, f.value));
  return result;
};
const setupDatabase = async () => {
  const dbFile = new MockFile();
  await dbFile.open();
  const database = await Database.open(dbFile);

  const transactionID = await database.startTransaction(new Set());

  return { dbFile, database, transactionID };
};

describe('Database: minimal requirements', () => {
  test('minimal requirements', async () => {
    const field1: Field = { name: 'id', value: 1 };
    const field2: Field = { name: 'size', value: 3980 };
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('size', 3980);

    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);

    const transactionID = await database.startTransaction(new Set());

    await database.createEmptyCollection('name', transactionID);
    await database.createDocument(document, 'name', transactionID);
    const d = await database.getDatabase(transactionID);
    expect(d).toHaveLength(1);
    const c = await database.getCollection('name', transactionID);
    expect(c).toBeDefined();
    expect(c!.documents).toHaveLength(1);
    c!.documents.forEach((doc) => expect(doc).toEqual(document));
    expect(c!.name).toEqual('name');
    expect(await database.getCollection('nonExistingCollection', transactionID)).toBe(undefined);

    const doc = await database.getDocument(1, 'name', transactionID);
    expect(doc).toBeDefined();
    expect(Database.getFieldOfDocument(doc!, field1.name)).toEqual(field1);
    expect(Database.getFieldOfDocument(doc!, field2.name)).toEqual(field2);
    await expect(database.getDocument(2, 'name', transactionID)).resolves.toBeUndefined();

    const f = await database.getField('name', 1, 'size', transactionID);
    expect(f).toBeDefined();
    expect(f).toEqual(field2);
    await expect(database.getField('name', 1, 'nonExistingField', transactionID)).resolves.toBeUndefined();

    const document2 = new Map<string, Value>() as Document;
    document2.set('id', 2);
    document2.set('size', 3980);

    const document3 = new Map<string, Value>() as Document;
    document3.set('id', '3');
    document3.set('size', 3980);

    const document4 = new Map<string, Value>() as Document;
    document4.set('id', 1);
    document4.set('size', 3980);

    await database.createDocument(document2, 'name', transactionID);
    await database.createDocument(document3, 'name', transactionID);
    await expect(database.createDocument(document4, 'name', transactionID)).rejects.toThrowError(); // Field with id "1" already exists

    await database.changeFieldValue('name', 1, 'size', 5, transactionID);
    const f1 = await database.getField('name', 1, 'size', transactionID);
    expect(f1).toBeDefined();
    expect(f1!.value).toEqual(5);

    await database.renameTraversableFields('name', 'size', 'length', transactionID);
    const f2 = await database.getField('name', 2, 'length', transactionID);
    const f3 = await database.getField('name', '3', 'length', transactionID);
    expect(f2!.value).toEqual(3980);
    expect(f3!.value).toEqual(3980);

    expect(
      await database.createCursor(
        'name',
        'length',
        { value: 0, id: false },
        undefined,
        true,
        undefined,
        false,
        transactionID,
      ),
    ).toBeDefined();

    await database.deleteField('name', 2, 'length', transactionID);
    await expect(database.getField('name', 2, 'size', transactionID)).resolves.toBeUndefined();
    await expect(database.deleteField('name', 2, 'id', transactionID)).rejects.toThrowError();

    await database.addField('name', 2, field2, transactionID);
    const f4 = await database.getField('name', 2, 'size', transactionID);
    expect(f4!.value).toEqual(3980);

    await database.deleteDocument(2, 'name', transactionID);
    const collection = await database.getCollection('name', transactionID);
    expect(collection).not.toContain(document2); // TODO: deeply check, because it will not contain the pointer anyway

    await database.renameCollection('name', 'newName', transactionID);
    expect(await database.getCollection('name', transactionID)).toBe(undefined);
    expect(await database.getCollection('newName', transactionID)).toBeDefined();

    await database.deleteCollection('newName', transactionID);
    expect(await database.getCollection('newName', transactionID)).toBe(undefined);
    expect(await database.getDatabase(transactionID)).toHaveLength(0);

    await database.commit(transactionID);
  });

  test('create document larger than 1 block', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;
    await database.createEmptyCollection('collection1', transactionID);
    const doc = new Map<string, Value>();
    doc.set('id', 1);
    for (let j = 1; j <= 2000; j++) {
      doc.set(j.toString(), j);
    }
    await database.createDocument(doc, 'collection1', transactionID);

    const receivedDoc = await database.getDocument(1, 'collection1', transactionID);
    expect(receivedDoc!.size).toEqual(2001);
    expect(receivedDoc).toStrictEqual(doc);
    const receivedField = await database.getField('collection1', 1, '2000', transactionID);
    expect(receivedField?.value).toEqual(2000);
  });
});
describe.sequential('Database: use cases', () => {
  test('start transaction', async () => {
    const setup = await setupDatabase();
    const database = setup.database;

    const transactionID1 = await database.startTransaction(new Set());
    await database.commit(transactionID1);

    const transactionID2 = await database.startTransaction(new Set());
    await database.createEmptyCollection('1', transactionID2);
    await expect(database.createEmptyCollection('2', transactionID1)).rejects.toThrow();
    await database.commit(transactionID2);
  });
  test('create a database', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.startTransaction(new Set());
    expect(await database.getCollectionNames()).toHaveLength(0);
  });
  test('open an existing database', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);

    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('testCollection', transactionID);
    expect(await database.getCollectionNames()).toHaveLength(1);
    await database.commit(transactionID);
    await dbFile.sync();
    await dbFile.close();
    // simulating closing and later reopening the file
    await dbFile.open();

    const newDatabase = await Database.open(dbFile);
    await newDatabase.startTransaction(new Set(['testCollection']));
    expect(await newDatabase.getCollectionNames()).toHaveLength(1);
    expect(await newDatabase.getCollectionNames()).toContain('testCollection');
  });
  test('create empty collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;
    await database.createEmptyCollection('name', transactionID);
    expect(await database.getCollectionNames()).toContain('name');
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(0);
  });
  test('add document to collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;
    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(1);
  });
  test('delete document from collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;
    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', true);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(1);
    await database.deleteDocument(true, 'name', transactionID);
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(0);
  });
  test('create Cursor object of given traversable field in given collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;
    await database.createEmptyCollection('name', transactionID);
    for (let i = 1; i < 10; i++) {
      const document = new Map<string, Value>() as Document;
      document.set('id', i.toString());
      document.set('population', i);
      await database.createDocument(document, 'name', transactionID);
    }
    const cursor1 = await database.createCursor(
      'name',
      'population',
      { value: 3, id: false },
      undefined,
      true,
      undefined,
      true,
      transactionID,
    ); //with starting value + with traversing order (from low to high values)
    expect(cursor1).toBeDefined();
    expect(cursor1.isDoneTraversing(transactionID)).toBe(false);
    let retrieveDocument = await cursor1.retrieveDocument(transactionID);
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('3'); // false < '3' => starting at '3'
    await cursor1.advanceCursor(transactionID);
    retrieveDocument = await cursor1.retrieveDocument(transactionID);
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('4');
    for (let i = 5; i <= 10; i++) await cursor1.advanceCursor(transactionID);
    expect(await cursor1.retrieveDocument(transactionID)).toBeUndefined();
    expect(cursor1.isDoneTraversing(transactionID)).toBe(true);

    const cursor2 = await database.createCursor(
      'name',
      'population',
      { value: 10, id: false },
      undefined,
      false,
      undefined,
      true,
      transactionID,
    ); //with starting value + with traversing order (from high to low values)
    retrieveDocument = await cursor2.retrieveDocument(transactionID);
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'population').value).toEqual(9);

    const cursor3 = await database.createCursor(
      'name',
      'population',
      { value: 0, id: false },
      undefined,
      true,
      undefined,
      true,
      transactionID,
    ); //with starting value + with no traversing order (should have same behavior as cursor1)
    expect(cursor3).toBeDefined();
    expect(cursor3.isDoneTraversing(transactionID)).toBe(false);
    retrieveDocument = await cursor3.retrieveDocument(transactionID);
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor3.advanceCursor(transactionID);
    expect(cursor3.isDoneTraversing(transactionID)).toBe(true);
    expect(await cursor3.retrieveDocument(transactionID)).toBeUndefined();

    const cursor4 = await database.createCursor(
      'name',
      'population',
      undefined,
      undefined,
      true,
      undefined,
      true,
      transactionID,
    ); //with no starting value + with traversing order (from low to high values)
    expect(cursor4).toBeDefined();
    expect(cursor4.isDoneTraversing(transactionID)).toBe(false);
    retrieveDocument = await cursor4.retrieveDocument(transactionID);
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor4.advanceCursor(transactionID);
    expect(cursor4.isDoneTraversing(transactionID)).toBe(true);
    expect(await cursor4.retrieveDocument(transactionID)).toBeUndefined();

    const cursor5 = await database.createCursor(
      'name',
      'population',
      undefined,
      undefined,
      false,
      undefined,
      true,
      transactionID,
    ); //with no starting value + with traversing order (from high to low values)
    retrieveDocument = await cursor5.retrieveDocument(transactionID);
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'population').value).toEqual(9);

    const cursor6 = await database.createCursor(
      'name',
      'population',
      undefined,
      undefined,
      true,
      undefined,
      true,
      transactionID,
    ); //with no starting value + with no traversing order (should have same behavior as cursor4)
    expect(cursor6).toBeDefined();
    expect(cursor6.isDoneTraversing(transactionID)).toBe(false);
    retrieveDocument = await cursor6.retrieveDocument(transactionID);
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor6.advanceCursor(transactionID);
    expect(cursor6.isDoneTraversing(transactionID)).toBe(true);
    expect(await cursor6.retrieveDocument(transactionID)).toBeUndefined();

    const cursor7 = await database.createCursor(
      'name',
      'population',
      undefined,
      { value: 7, id: false },
      undefined,
      undefined,
      true,
      transactionID,
    ); //with end value + with no traversing order (from low to high values)
    expect(cursor7).toBeDefined();
    expect(cursor7.isDoneTraversing(transactionID)).toBe(false);
    retrieveDocument = await cursor7.retrieveDocument(transactionID);
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 5; i++) await cursor7.advanceCursor(transactionID);
    expect(cursor7.isDoneTraversing(transactionID)).toBe(false);
    retrieveDocument = await cursor7.retrieveDocument(transactionID);
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('6');
    await cursor7.advanceCursor(transactionID);
    expect(cursor7.isDoneTraversing(transactionID)).toBe(true);
    expect(await cursor7.retrieveDocument(transactionID)).toBeUndefined();

    const cursor8 = await database.createCursor(
      'name',
      'population',
      { value: 5, id: false },
      { value: 2, id: 'aaaaaaaaaaaaaaaaa' },
      false,
      undefined,
      true,
      transactionID,
    ); //with end value + with traversing order (from low to high values)
    expect(cursor8).toBeDefined();
    expect(cursor8.isDoneTraversing(transactionID)).toBe(false);
    retrieveDocument = await cursor8.retrieveDocument(transactionID);
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('4');
    await cursor8.advanceCursor(transactionID);
    expect(cursor8.isDoneTraversing(transactionID)).toBe(false);
    retrieveDocument = await cursor8.retrieveDocument(transactionID);
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('3');
    await cursor8.advanceCursor(transactionID);
    expect(cursor8.isDoneTraversing(transactionID)).toBe(true);
    expect(await cursor8.retrieveDocument(transactionID)).toBeUndefined();
  });
  test('delete document from collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;
    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(1);
    await database.deleteDocument(1, 'name', transactionID);
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(0);
  });
  test('commit', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const blockFile = await PageTableFile.open(dbFile);
    const database = await Database.openFromBlockfile(blockFile);

    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('name', transactionID);
    await database.createDocument(createDocument(createField('id', 0)), 'name', transactionID);
    await database.commit(transactionID);

    // check that changes have been saved
    const blockFile2 = await PageTableFile.open(dbFile);
    const database2 = await Database.openFromBlockfile(blockFile2);
    const transactionID2 = await database2.startTransaction(new Set(['name']));
    expect(await database2.getCollectionNames()).toContain('name');
    expect(await database2.getDocument(0, 'name', transactionID2)).toBeDefined();
    await database2.createDocument(createDocument(createField('id', 1)), 'name', transactionID2);

    // check that uncommitted changes are not saved

    const blockFile3 = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    const database3 = await Database.openFromBlockfile(blockFile3);
    const transactionID3 = await database3.startTransaction(new Set(['name']));
    expect(await database3.getDocument(1, 'name', transactionID3)).toBeUndefined();
  });

  test('delete collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    expect(await database.getCollectionNames()).toContain('name');
    await database.deleteCollection('name', transactionID);
    expect(await database.getCollectionNames()).not.toContain('name');
  });
  test('rename collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    expect(await database.getCollectionNames()).toContain('name');
    await database.renameCollection('name', 'newName', transactionID);
    expect(await database.getCollectionNames()).not.toContain('name');
    expect(await database.getCollectionNames()).toContain('newName');
  });
  test('add field to given document', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getDocument(1, 'name', transactionID))!.size).toEqual(2);
    const fieldCity = { name: 'city', value: 'Tessenderlo' };
    await database.addField('name', 1, fieldCity, transactionID);
    expect((await database.getDocument(1, 'name', transactionID))!.size).toEqual(3);
  });
  test('delete field of given document', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getDocument(1, 'name', transactionID))!.size).toEqual(2);
    const fieldCity = { name: 'city', value: 'Tessenderlo' };
    await database.addField('name', 1, fieldCity, transactionID);
    expect((await database.getDocument(1, 'name', transactionID))!.size).toEqual(3);
    await database.deleteField('name', 1, 'city', transactionID);
    expect((await database.getDocument(1, 'name', transactionID))!.size).toEqual(2);
  });
  test('change field value of given document', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getField('name', 1, 'population', transactionID))!.value).toEqual('thousand');
    await database.changeFieldValue('name', 1, 'population', 3980, transactionID);
    expect((await database.getField('name', 1, 'population', transactionID))!.value).not.toEqual('thousand');
    expect((await database.getField('name', 1, 'population', transactionID))!.value).toEqual(3980);
  });
  test('rename fields in a given collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect(await database.getField('name', 1, 'population', transactionID)).toBeDefined();
    await database.renameTraversableFields('name', 'population', 'inwonersaantal', transactionID);
    expect(await database.getField('name', 1, 'inwonersaantal', transactionID)).toBeDefined();
    await expect(database.getField('name', 1, 'population', transactionID)).resolves.toBeUndefined();
  });
  test('get database', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getDatabase(transactionID)).size).toEqual(1);
  });
  test('get names of all collections', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getCollectionNames()).size).toEqual(1);
  });
  test('get certain collection', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getCollection('name', transactionID))!.name).toEqual('name');
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(1);
  });
  test('get certain document', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name', transactionID);
    expect((await database.getDocument(1, 'name', transactionID))!.size).toEqual(2);
  });
  test('get certain field', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');

    await database.createDocument(document, 'name', transactionID);
    expect((await database.getField('name', 1, 'population', transactionID))!.value).toEqual('thousand');
    expect((await database.getCollection('name', transactionID))!.documents.size).toEqual(1);
  });
  test('visualize log', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    let transactionID = setup.transactionID;

    await database.createEmptyCollection('name', transactionID);
    let document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('stat', '100');
    await database.createDocument(document, 'name', transactionID);

    transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('cities', transactionID);
    document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'cities', transactionID);

    transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('books', transactionID);
    document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('harry potter', 'potter+voldemort');
    await database.createDocument(document, 'books', transactionID);

    //await database.visualizeLog();
  });
  test('create exclusive cursor', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = setup.transactionID;
    await database.createEmptyCollection('name', transactionID);
    await database.createDocument(createDocument(createField('id', 1), createField('field', 1)), 'name', transactionID);
    await database.createDocument(createDocument(createField('id', 2), createField('field', 2)), 'name', transactionID);
    await database.createDocument(createDocument(createField('id', 3), createField('field', 3)), 'name', transactionID);
    const cursor = await database.createCursor(
      'name',
      'field',
      { value: 1, id: 1 },
      { value: 3, id: 3 },
      true,
      undefined,
      false,
      transactionID,
    );
    const document = await cursor.retrieveDocument(transactionID);
    expect(document?.get('id')).toBe(2);
    expect(document?.get('field')).toBe(2);
    expect(await cursor.advanceCursor(transactionID)).toStrictEqual([false, 0]);
  });
});
describe('Database: edge cases', () => {
  let database: Database;
  let transactionID: number | undefined;

  beforeEach(async () => {
    const setup = await setupDatabase();
    database = setup.database;
    transactionID = setup.transactionID;
    await database.createEmptyCollection('collection1', transactionID);
  });

  test('creating two documents with same id should fail', async () => {
    const fieldId1 = createField('id', 1);
    const fieldId2 = createField('id', 1);
    const document1 = createDocument(fieldId1);
    const document2 = createDocument(fieldId2);
    await database.createDocument(document1, 'collection1', transactionID);
    await expect(database.createDocument(document2, 'collection1', transactionID)).rejects.toThrow();
  });
  test('should handle large data without crashing', async () => {
    // TODO: this test is difficult with MockFile because it's not that large
    // ???
  });
  test('retrieving non-existing document should return undefined', async () => {
    const nonExistingId = 'nonexistent';
    await expect(database.getDocument(nonExistingId, 'collection1', transactionID)).resolves.toBeUndefined();
  });
  test('adding an existing field to a document should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);

    await expect(database.addField('collection1', 1, createField('name', 'test2'), transactionID)).rejects.toThrow();
  });
  test('deleting non-existing document should fail', async () => {
    const nonExistingId = 'nonexistent';
    await expect(database.deleteDocument(nonExistingId, 'collection1', transactionID)).rejects.toThrow();
  });
  test('renaming non-existing collection should fail', async () => {
    await expect(database.renameCollection('nonexistent', 'newName', transactionID)).rejects.toThrow();
  });
  test('trying to add a field to a deleted document should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);
    await database.deleteDocument(1, 'collection1', transactionID);

    await expect(database.addField('collection1', 1, createField('field', 'value'), transactionID)).rejects.toThrow();
  });
  test('creating a collection with an empty name should fail', async () => {
    await expect(database.createEmptyCollection('', transactionID)).rejects.toThrow();
  });
  test('creating a collection with a name exceeding maximum length should fail', async () => {
    const longName = 'a'.repeat(MAXIMUM_LENGTH_COLLECTION_NAME + 1);
    await expect(database.createEmptyCollection(longName, transactionID)).rejects.toThrow();
  });
  test('adding a field with an empty name to a document should fail', async () => {
    const invalidField = createField('', 'value');
    const document = createDocument(invalidField);

    await expect(database.createDocument(document, 'collection1', transactionID)).rejects.toThrow();
  });
  test('adding a field with a name exceeding maximum length should fail', async () => {
    const longFieldName = 'a'.repeat(MAXIMUM_LENGTH_FIELD_NAME + 1);
    const invalidField = createField(longFieldName, 'value');
    const document = createDocument(invalidField);

    await expect(database.createDocument(document, 'collection1', transactionID)).rejects.toThrow();
  });
  test('creating a document with no fields should fail', async () => {
    const emptyDocument = createDocument();
    await expect(database.createDocument(emptyDocument, 'collection1', transactionID)).rejects.toThrow();
  });
  test('creating a document without "id" field should fail', async () => {
    const document = createDocument(createField('test', 'name'));
    await expect(database.createDocument(document, 'collection1', transactionID)).rejects.toThrow();
  });
  test('retrieving a field from a document with a non-existing field name should return undefined', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);

    await expect(database.getField('collection1', 1, 'nonexistentField', transactionID)).resolves.toBeUndefined();
  });
  test('renaming a field to an already existing field name should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);

    await expect(database.renameTraversableFields('collection1', 'id', 'name', transactionID)).rejects.toThrow();
  });
  test('deleting a field from a document should not affect other fields', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);

    await expect(database.deleteField('collection1', 1, 'name', transactionID)).resolves.not.toThrow();
    const updatedDocument = await database.getDocument(1, 'collection1', transactionID);
    expect(updatedDocument).not.toContainEqual(createField('name', 'test'));
    expect(updatedDocument?.has('id')).toBe(true);
    expect(updatedDocument?.get('id')).toBe(1);
  });
  test('adding a collection after deletion should create a new collection', async () => {
    await database.deleteCollection('collection1', transactionID);

    await expect(database.createEmptyCollection('collection1', transactionID)).resolves.not.toThrow();
    const collectionNames = await database.getCollectionNames();
    expect(collectionNames).toContain('collection1');
  });
  test('retrieving a collection after deletion should return undefined', async () => {
    await database.deleteCollection('collection1', transactionID);
    expect(await database.getCollection('collection1', transactionID)).toBe(undefined);
  });
  test('creating duplicate collections should fail', async () => {
    await expect(database.createEmptyCollection('collection1', transactionID)).rejects.toThrow();
  });
  test('cursor traversal beyond limits should return undefined', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);
    const cursor = await database.createCursor(
      'collection1',
      'id',
      { value: 1, id: 1 },
      undefined,
      true,
      undefined,
      false,
      transactionID,
    );
    await cursor.advanceCursor(transactionID);
    await expect(cursor.retrieveDocument(transactionID)).resolves.toBeUndefined();
  });
  test('committing concurrently should not throw errors', async () => {
    await database.commit(transactionID);
    await database.commit(await database.startTransaction(new Set()));
    await database.commit(await database.startTransaction(new Set()));
    await database.commit(await database.startTransaction(new Set()));
    await database.commit(await database.startTransaction(new Set()));
    await database.commit(await database.startTransaction(new Set()));
  });
  test('circular field renaming should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);
    await expect(database.renameTraversableFields('collection1', 'name', 'id', transactionID)).rejects.toThrow();
  });
  test('adding a field with a duplicate name differing only by case should not fail', async () => {
    const document = createDocument(createField('id', 1), createField('Name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);
    await expect(
      database.addField('collection1', 1, createField('name', 'test2'), transactionID),
    ).resolves.not.toThrow();
  });
  test('create document with length bigger than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    for (let i = 0; i < 359; i++) document.set(i.toString(), i);

    await database.createDocument(document, 'collection1', transactionID);
    const doc = await database.getDocument(1, 'collection1', transactionID);
    for (let i = 0; i < 359; i++) expect(doc?.get(i.toString())).toEqual(i);
  });
  test('add field to document makes document bigger than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 358; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1', transactionID);
    const field = { name: 'tooMuch', value: 'tooMuch' };
    await database.addField('collection1', 1, field, transactionID);
  });
  test('rename collection with wrong new name', async () => {
    await expect(database.renameCollection('collection1', '', transactionID)).rejects.toThrow();
  });
  test('add traversable fields to already existing traversable field in the collection', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    const doc2 = createDocument({ name: 'id', value: 2 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await database.createDocument(doc2, 'collection1', transactionID);
    await database.addField('collection1', 1, { name: 'traversableField', value: '5' }, transactionID);
    await database.addField('collection1', 2, { name: 'traversableField', value: '6' }, transactionID);
  });
  test('deleting a non existing field', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1', transactionID);
    await expect(database.deleteField('collection1', 1, 'nonExistingField', transactionID)).rejects.toThrow();
  });
  test('change value of field of document with too large value', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 158; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1', transactionID);
    await expect(
      database.changeFieldValue('collection1', 1, '0', 'x'.repeat(MAXIMUM_LENGTH_FIELD_VALUE + 1), transactionID),
    ).rejects.toThrow();
  });
  test('change non existing field', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 358; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1', transactionID);
    await expect(
      database.changeFieldValue('collection1', 1, 'nonExistingField', 'error', transactionID),
    ).rejects.toThrow();
  });
  test('change name of field of document makes document longer than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 358; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1', transactionID);
    await database.renameTraversableFields('collection1', '1', 'differentNameSameLen', transactionID);
  });
  test('get document of non existing collection', async () => {
    await expect(
      database.getDocument('nonExistingCollection', 'nonExistingIdButDoesntMatterForThisTest', transactionID),
    ).rejects.toThrow();
  });
  test('get non existing field of document', () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 358; i++) document.set(i.toString(), i);
    expect(() => Database.getFieldOfDocument(document, 'nonExistingField')).toThrow();
  });
  test('create document with empty field names', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    document.set('', 1);

    await expect(database.createDocument(document, 'collection1', transactionID)).rejects.toThrow();
  });
  test('create document with too long field names', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    document.set('x'.repeat(MAXIMUM_LENGTH_FIELD_NAME + 1), 1);
    await expect(database.createDocument(document, 'collection1', transactionID)).rejects.toThrow();
  });
  test('create cursor of non traversable field', async () => {
    await expect(
      database.createCursor(
        'collection1',
        '_nonTraversableField',
        undefined,
        undefined,
        undefined,
        undefined,
        true,
        transactionID,
      ),
    ).rejects.toThrow();
  });
  test('create cursor of non existing collection', async () => {
    await expect(
      database.createCursor(
        'nonExistingCollection',
        'nonExistingField',
        undefined,
        undefined,
        undefined,
        undefined,
        true,
        transactionID,
      ),
    ).rejects.toThrow();
  });
  test('create cursor of non existing field', async () => {
    await expect(
      database.createCursor(
        'collection1',
        'nonExistingField',
        undefined,
        undefined,
        undefined,
        undefined,
        true,
        transactionID,
      ),
    ).rejects.toThrow();
  });
  test('create document with collection name empty or too long or non existing', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    document.set('x'.repeat(MAXIMUM_LENGTH_FIELD_NAME), 1);
    await expect(database.createDocument(document, '', transactionID)).rejects.toThrow();
    await expect(
      database.createDocument(document, 'x'.repeat(MAXIMUM_LENGTH_COLLECTION_NAME + 1), transactionID),
    ).rejects.toThrow();
    await expect(database.createDocument(document, 'nonExistingName', transactionID)).rejects.toThrow();
  });
  test('delete collection with non existing collection name', async () => {
    await expect(database.deleteCollection('nonExistingName', transactionID)).rejects.toThrow();
  });
  test('add field with wrong name (id or too long or empty)', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await expect(database.addField('collection1', 1, { name: 'id', value: '5' }, transactionID)).rejects.toThrow();
    await expect(database.addField('collection1', 1, { name: '', value: '5' }, transactionID)).rejects.toThrow();
    await expect(
      database.addField(
        'collection1',
        1,
        {
          name: 'x'.repeat(MAXIMUM_LENGTH_FIELD_NAME + 1),
          value: '5',
        },
        transactionID,
      ),
    ).rejects.toThrow();
  });
  test('add non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: '5' }, transactionID);
  });
  test('delete field from non existing document', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await expect(
      database.deleteField('collection1', 'nonExistingId', '_nonTraversableField', transactionID),
    ).rejects.toThrow();
  });
  test('delete non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: 1 }, transactionID);
    await database.deleteField('collection1', 1, '_nonTraversableField', transactionID);
  });
  test('delete non existing field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await expect(database.deleteField('collection1', 1, 'nonExistingField', transactionID)).rejects.toThrow();
  });
  test('change id field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await expect(database.changeFieldValue('collection1', 1, 'id', 2, transactionID)).rejects.toThrow();
  });
  test('change field from non existing document', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await expect(database.changeFieldValue('collection1', 2, 'field', 2, transactionID)).rejects.toThrow();
  });
  test('change non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: 1 }, transactionID);
    await database.changeFieldValue('collection1', 1, '_nonTraversableField', 2, transactionID);
  });
  test('rename non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: 1 }, transactionID);
    await expect(
      database.renameTraversableFields('collection1', '_nonTraversableField', 'newName', transactionID),
    ).rejects.toThrow();
  });
  test('rename field with illegal new name', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await database.addField('collection1', 1, { name: 'field', value: 1 }, transactionID);
    await expect(database.renameTraversableFields('collection1', 'field', '', transactionID)).rejects.toThrow();
    await expect(
      database.renameTraversableFields(
        'collection1',
        'field',
        'x'.repeat(MAXIMUM_LENGTH_FIELD_NAME + 1),
        transactionID,
      ),
    ).rejects.toThrow();
  });
  test('rename non existing field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await database.addField('collection1', 1, { name: 'field', value: 1 }, transactionID);
    await expect(
      database.renameTraversableFields('collection1', 'nonExistingField', 'validName', transactionID),
    ).rejects.toThrow();
  });
  test('trying to retreive document from cursor that is done traversing', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);
    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('name', transactionID);

    const document = new Map<string, Value>();
    document.set('id', '1');
    document.set('population', 1);
    await database.createDocument(document, 'name', transactionID);

    const cursor1 = await database.createCursor(
      'name',
      'population',
      { value: 3, id: false },
      undefined,
      true,
      undefined,
      true,
      transactionID,
    ); //with starting value + with traversing order (from low to high values)
    expect(cursor1).toBeDefined();
    expect(cursor1.isDoneTraversing(transactionID)).toBe(false);
    const retrieveDocument = await cursor1.retrieveDocument(transactionID);
    expect(retrieveDocument).toBeUndefined();
    expect(cursor1.isDoneTraversing(transactionID)).toBe(true);
  });
  test('add field with empty name', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await expect(database.addField('collection1', 1, { name: '', value: 1 }, transactionID)).rejects.toThrow();
    await expect(database.addField('collection1', 1, { name: 'notEmpty', value: '' }, transactionID)).rejects.toThrow();
  });
  test('rename non existent field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1', transactionID);
    await expect(
      database.renameTraversableFields('collection1', '_oldnameDoesntExist', 'ja', transactionID),
    ).rejects.toThrow();
  });
  test('different end values of cursor object', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);

    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('name', transactionID);
    const document = new Map<string, Value>();
    document.set('id', '1');
    document.set('population', 1);
    await database.createDocument(document, 'name', transactionID);

    const cursor1 = await database.createCursor(
      'name',
      'population',
      undefined,
      { value: 3, id: false },
      true,
      undefined,
      true,
      transactionID,
    );
    const cursor2 = await database.createCursor(
      'name',
      'population',
      undefined,
      { value: 3, id: false },
      true,
      undefined,
      true,
      transactionID,
    );
    const cursor3 = await database.createCursor(
      'name',
      'population',
      undefined,
      { value: 3, id: '0' },
      true,
      undefined,
      true,
      transactionID,
    );
    expect(cursor1).toBeDefined();
    expect(cursor2).toBeDefined();
    expect(cursor3).toBeDefined();
    await cursor1.advanceCursor(transactionID);
    await cursor2.advanceCursor(transactionID);
    await cursor3.advanceCursor(transactionID);
  });
  test('different end values of cursor object', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);
    const transactionID = await database.startTransaction(new Set());

    for (let i = 0; i < 20; i++) {
      await database.createEmptyCollection(i.toString(), transactionID);

      for (let j = 0; j < 20; j++) {
        const document = new Map<string, Value>();
        document.set('id', j.toString());
        await database.createDocument(document, i.toString(), transactionID);
      }
    }
    await database.visualizeBTrees(transactionID);
  });
  test('create delete repeat', async () => {
    const filePath = path.join(__dirname, 'bench-file-1.test');
    const file = new RealFile(filePath);
    await file.create();
    await file.truncate(0);

    const database = await Database.open(file);
    const transactionID = await database.startTransaction(new Set());

    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);

    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);

    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);

    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
    await database.createEmptyCollection('collection1', transactionID);
    await database.deleteCollection('collection1', transactionID);
  });
  test('modify document (originally 2 blocks) makes document smaller than 1 block and later bigger than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determined by brute force testing
    for (let i = 0; i < 400; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1', transactionID);
    for (let i = 0; i < 399; i++) await database.deleteField('collection1', 1, i.toString(), transactionID);
    // the amount here is determined by brute force testing, as you can see: adding fields one by one is less memory efficient than creating a big document from the beginning
    for (let i = 0; i < 399; i++)
      await database.addField('collection1', 1, { name: i.toString(), value: i }, transactionID);
  });
});
describe('Vector Database', () => {
  test('Finds the right document', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('!collection1', transactionID);
    for (let j = 0; j < 20; j++) {
      const document = new Map<string, Value>();
      document.set('id', j.toString());
      await database.createDocument(document, '!collection1', transactionID);
    }
    const document = new Map<string, Value>();
    document.set('id', 'ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ');
    await database.createDocument(document, '!collection1', transactionID);

    expect((await database.search('!collection1', 'ZZZ', transactionID))[0]).toEqual(document);
  }, 15000);
  test('Can build a search index', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('!collection1', transactionID);
    for (let j = 0; j < 20; j++) {
      const document = new Map<string, Value>();
      document.set('id', j.toString());
      await database.createDocument(document, '!collection1', transactionID);
    }
    await database.buildHNSWIndex('!collection1', transactionID);
    const document = new Map<string, Value>();
    document.set('id', 'ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ');
    await database.createDocument(document, '!collection1', transactionID);

    expect((await database.search('!collection1', 'ZZZ', transactionID))[0]).toEqual(document);
  }, 15000);
  test('Can remove a search index', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('!collection1', transactionID);
    for (let j = 0; j < 20; j++) {
      const document = new Map<string, Value>();
      document.set('id', j.toString());
      await database.createDocument(document, '!collection1', transactionID);
    }
    await database.buildHNSWIndex('!collection1', transactionID);
    await database.deleteHNSWIndex('!collection1', transactionID);
  });
  test('minimal requirements with index', async () => {
    const field1: Field = { name: 'id', value: 1 };
    const field2: Field = { name: 'size', value: 3980 };
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('size', 3980);

    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('!name', transactionID);
    await database.buildHNSWIndex('!name', transactionID);
    await database.createDocument(document, '!name', transactionID);
    const d = await database.getDatabase(transactionID);
    expect(d).toHaveLength(1);
    const c = await database.getCollection('!name', transactionID);
    expect(c).toBeDefined();
    expect(c!.documents).toHaveLength(1);
    c!.documents.forEach((doc) => expect(doc).toEqual(document));
    expect(c!.name).toEqual('!name');
    expect(await database.getCollection('nonExistingCollection', transactionID)).toBe(undefined);

    await database.search('!name', 'test', transactionID);

    const doc = await database.getDocument(1, '!name', transactionID);
    expect(doc).toBeDefined();
    expect(Database.getFieldOfDocument(doc!, field1.name)).toEqual(field1);
    expect(Database.getFieldOfDocument(doc!, field2.name)).toEqual(field2);
    await expect(database.getDocument(2, '!name', transactionID)).resolves.toBeUndefined();

    const f = await database.getField('!name', 1, 'size', transactionID);
    expect(f).toBeDefined();
    expect(f).toEqual(field2);
    await expect(database.getField('!name', 1, 'nonExistingField', transactionID)).resolves.toBeUndefined();

    const document2 = new Map<string, Value>() as Document;
    document2.set('id', 2);
    document2.set('size', 3980);

    const document3 = new Map<string, Value>() as Document;
    document3.set('id', '3');
    document3.set('size', 3980);

    const document4 = new Map<string, Value>() as Document;
    document4.set('id', 1);
    document4.set('size', 3980);

    await database.createDocument(document2, '!name', transactionID);
    await database.createDocument(document3, '!name', transactionID);
    await expect(database.createDocument(document4, '!name', transactionID)).rejects.toThrowError(); // Field with id "1" already exists
    await database.search('!name', 'test', transactionID);

    await database.changeFieldValue('!name', 1, 'size', 5, transactionID);
    const f1 = await database.getField('!name', 1, 'size', transactionID);
    expect(f1).toBeDefined();
    expect(f1!.value).toEqual(5);

    await database.renameTraversableFields('!name', 'size', 'length', transactionID);
    const f2 = await database.getField('!name', 2, 'length', transactionID);
    const f3 = await database.getField('!name', '3', 'length', transactionID);
    expect(f2!.value).toEqual(3980);
    expect(f3!.value).toEqual(3980);
    let res = await database.search('!name', 'test', transactionID);
    expect(res[0].keys()).not.toContain('size');

    expect(
      await database.createCursor(
        '!name',
        'length',
        { value: 0, id: false },
        undefined,
        true,
        undefined,
        false,
        transactionID,
      ),
    ).toBeDefined();

    await database.deleteField('!name', 2, 'length', transactionID);
    await expect(database.getField('!name', 2, 'size', transactionID)).resolves.toBeUndefined();
    await expect(database.deleteField('!name', 2, 'id', transactionID)).rejects.toThrowError();

    await database.addField('!name', 2, field2, transactionID);
    const f4 = await database.getField('!name', 2, 'size', transactionID);
    expect(f4!.value).toEqual(3980);

    await database.deleteDocument(2, '!name', transactionID);
    const collection = await database.getCollection('!name', transactionID);
    expect(collection).not.toContain(document2);
    res = await database.search('!name', 'test', transactionID);
    expect(res.map((doc) => doc.get('id'))).not.toContain(2);

    await database.renameCollection('!name', 'newName', transactionID);
    expect(await database.getCollection('!name', transactionID)).toBe(undefined);
    expect(await database.getCollection('newName', transactionID)).toBeDefined();

    await database.deleteCollection('newName', transactionID);
    expect(await database.getCollection('newName', transactionID)).toBe(undefined);
    expect(await database.getDatabase(transactionID)).toHaveLength(0);

    await database.commit(transactionID);
  });
});
describe('Database: transactions + crash consistency', () => {
  test('transaction: acquire collections already in use', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const blockFile = await PageTableFile.open(dbFile);
    const database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('collection', setup);
    await database.commit(setup);

    await database.startTransaction(new Set(['collection']));
    await expect(database.startTransaction(new Set(['collection']))).rejects.toThrow();
  });
  test('transaction: creating new collection adds it to acquired collections', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const blockFile = await PageTableFile.open(dbFile);
    const database = await Database.openFromBlockfile(blockFile);

    const t1 = await database.startTransaction(new Set());
    await database.createEmptyCollection('collection', t1);
    await expect(database.startTransaction(new Set(['collection']))).rejects.toThrow();
  });
  test('transaction: renaming collection adds both collections names to acquired collections', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const blockFile = await PageTableFile.open(dbFile);
    const database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('collection', setup);
    await database.commit(setup);

    const t1 = await database.startTransaction(new Set(['collection']));
    await database.renameCollection('collection', 'new', t1);
    await expect(database.startTransaction(new Set(['collection']))).rejects.toThrow();
    await expect(database.startTransaction(new Set(['new']))).rejects.toThrow();
  });
  test('transaction: deleting collection does not delete it from acquired collections', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const blockFile = await PageTableFile.open(dbFile);
    const database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('collection', setup);
    await database.commit(setup);

    const t1 = await database.startTransaction(new Set(['collection']));
    await database.deleteCollection('collection', t1);
    await expect(database.startTransaction(new Set(['collection']))).rejects.toThrow();
  });
  test('transaction: collection access freed after commit', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const blockFile = await PageTableFile.open(dbFile);
    const database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('collection', setup);
    await database.commit(setup);

    const t1 = await database.startTransaction(new Set(['collection']));
    await expect(database.startTransaction(new Set(['collection']))).rejects.toThrow();
    await database.commit(t1);
    await expect(database.startTransaction(new Set(['collection']))).resolves.not.toThrow();
  });
  test('crash consistency: discard uncommited changes', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);
    const transactionID = await database.startTransaction(new Set());
    await database.createEmptyCollection('name', transactionID);
    await database.createDocument(createDocument(createField('id', 1)), 'name', transactionID);
    await database.addField('name', 1, { name: 'field', value: 'oldValue' }, transactionID);
    await database.commit(transactionID);

    const transactionID2 = await database.startTransaction(new Set(['name']));
    await database.changeFieldValue('name', 1, 'field', 'newValue', transactionID2);
    dbFile.crash();
    await expect(database.commit(transactionID2)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    await expect(database.createEmptyCollection('test', transactionID2)).rejects.toThrow();
    const transactionID3 = await database.startTransaction(new Set(['name']));
    expect((await database.getField('name', 1, 'field', transactionID3))?.value).not.toBe('newValue');
    expect((await database.getField('name', 1, 'field', transactionID3))?.value).toBe('oldValue');
  });
  test('restore: createEmptyCollection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    await expect(database.startTransaction(new Set(['discarded']))).rejects.toThrow();
    const restored = await database.startTransaction(new Set([]));
    await expect(database.createEmptyCollection('discarded', restored)).resolves.not.toThrow();
  });
  test('restore: deleteCollection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['discarded', 'yes'],
      ['id', 1],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.deleteCollection('discarded', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    assert(restored !== undefined);
    expect(await database.getDocument(1, 'discarded', restored)).toStrictEqual(doc);
  });
  test('restore: renameCollection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.renameCollection('discarded', 'renamed', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    await expect(database.startTransaction(new Set(['renamed']))).rejects.toThrow();
    const restored = await database.startTransaction(new Set(['discarded']));
    await expect(database.createEmptyCollection('renamed', restored)).resolves.not.toThrow();
  });
  test('restore: createDocument', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    const doc = new Map<string, Value>([
      ['discarded', 'yes'],
      ['id', 1],
    ]) as Document;
    await database.createDocument(doc, 'discarded', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getDocument(1, 'discarded', restored)).toBeUndefined();
    await expect(database.createDocument(doc, 'discarded', restored)).resolves.not.toThrow();
  });
  test('restore: deleteDocument', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['discarded', 'yes'],
      ['id', 1],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.deleteDocument(1, 'discarded', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    await expect(database.getDocument(1, 'discarded', restored)).resolves.not.toThrow();
    await expect(database.createDocument(doc, 'discarded', restored)).rejects.toThrow();
  });
  test('restore: addField', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['discarded', 'yes'],
      ['id', 1],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.addField('discarded', 1, { name: 'new', value: 2 }, discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getField('discarded', 1, 'new', restored)).toEqual(undefined);
    await expect(database.addField('discarded', 1, { name: 'new', value: 2 }, restored)).resolves.not.toThrow();
  });
  test('restore: deleteField', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['discarded', 'yes'],
      ['id', 1],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.deleteField('discarded', 1, 'discarded', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    await expect(database.addField('discarded', 1, { name: 'discarded', value: 2 }, restored)).rejects.toThrow();
    await expect(database.getField('discarded', 1, 'discarded', restored)).resolves.not.toThrow();
  });
  test('restore: changeFieldValue', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['discarded', 'yes'],
      ['id', 1],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.changeFieldValue('discarded', 1, 'discarded', 'newvalue', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    assert((await database.getField('discarded', 1, 'discarded', restored)) !== undefined);
    expect((await database.getField('discarded', 1, 'discarded', restored))?.value).not.toBe('newvalue');
    expect((await database.getField('discarded', 1, 'discarded', restored))?.value).toBe('yes');
  });
  test('restore: renameTraversableFields', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['discarded', 'yes'],
      ['id', 1],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.renameTraversableFields('discarded', 'discarded', 'newname', discardedTransaction);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    await expect(database.renameTraversableFields('discarded', 'newname', 'test', restored)).rejects.toThrow();
    await expect(database.renameTraversableFields('discarded', 'discarded', 'test', restored)).resolves.not.toThrow();
  });
  test('restore: undo multiple transactions', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded1', setup);
    await database.createEmptyCollection('discarded2', setup);
    await database.createEmptyCollection('discarded3', setup);
    await database.createEmptyCollection('discarded4', setup);
    await database.createEmptyCollection('discarded5', setup);
    await database.commit(setup);

    const commitedTransaction = await database.startTransaction(new Set());
    const discarded1 = await database.startTransaction(new Set(['discarded1']));
    const discarded2 = await database.startTransaction(new Set(['discarded2']));
    const discarded3 = await database.startTransaction(new Set(['discarded3']));
    const discarded4 = await database.startTransaction(new Set(['discarded4']));
    const discarded5 = await database.startTransaction(new Set(['discarded5']));
    await database.deleteCollection('discarded1', discarded1);
    await database.deleteCollection('discarded2', discarded2);
    await database.deleteCollection('discarded3', discarded3);
    await database.deleteCollection('discarded4', discarded4);
    await database.deleteCollection('discarded5', discarded5);
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discarded1)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded1', 'discarded2']));
    expect(await database.getCollection('discarded1', restored)).toBeDefined();
    expect(await database.getCollection('discarded2', restored)).toBeDefined();
  });
  test('restore: undo all operations', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.createEmptyCollection('new', discardedTransaction);
    const doc = new Map<string, Value>([
      ['id', 1],
      ['test', 'test'],
    ]) as Document;
    await database.createDocument(doc, 'new', discardedTransaction);
    await database.createDocument(doc, 'discarded', discardedTransaction);
    await database.addField('new', 1, { name: 'new', value: 1 }, discardedTransaction);
    await database.addField('discarded', 1, { name: 'new', value: 1 }, discardedTransaction);
    await database.changeFieldValue('new', 1, 'new', 2, discardedTransaction);
    await database.changeFieldValue('discarded', 1, 'new', 2, discardedTransaction);
    await database.renameTraversableFields('new', 'new', 'old', discardedTransaction);
    await database.renameTraversableFields('discarded', 'new', 'old', discardedTransaction);
    await database.changeFieldValue('new', 1, 'old', 'old', discardedTransaction);
    await database.changeFieldValue('discarded', 1, 'old', 'old', discardedTransaction);
    await database.deleteField('new', 1, 'old', discardedTransaction);
    await database.deleteField('discarded', 1, 'old', discardedTransaction);
    await database.deleteDocument(1, 'new', discardedTransaction);
    await database.deleteDocument(1, 'discarded', discardedTransaction);
    await database.createDocument(doc, 'new', discardedTransaction);
    await database.createDocument(doc, 'discarded', discardedTransaction);
    await database.deleteCollection('new', discardedTransaction);
    await database.deleteCollection('discarded', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getCollection('discarded', restored)).toBeDefined();
    await expect(database.startTransaction(new Set(['new']))).rejects.toThrow();
    await expect(database.createEmptyCollection('new', restored)).resolves.not.toThrow();
  });
  test('restore: createEmptyCollection >> deleteCollection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const discardedTransaction = await database.startTransaction(new Set([]));
    await database.createEmptyCollection('discarded', discardedTransaction);
    await database.deleteCollection('discarded', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    await expect(database.startTransaction(new Set(['discarded']))).rejects.toThrow();
    const restored = await database.startTransaction(new Set([]));
    await expect(database.createEmptyCollection('discarded', restored)).resolves.not.toThrow();
  });
  test('restore: createEmptyCollection >> renameCollection >> deleteCollection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const discardedTransaction = await database.startTransaction(new Set([]));
    await database.createEmptyCollection('discarded', discardedTransaction);
    await database.renameCollection('discarded', 'new', discardedTransaction);
    await database.deleteCollection('new', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    await expect(database.startTransaction(new Set(['discarded']))).rejects.toThrow();
    const restored = await database.startTransaction(new Set([]));
    await expect(database.createEmptyCollection('discarded', restored)).resolves.not.toThrow();
  });
  test('restore: deleteCollection >> createEmptyCollection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.deleteCollection('discarded', discardedTransaction);
    await database.createEmptyCollection('discarded', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getCollection('discarded', restored)).toBeDefined();
  });
  test('restore: createDocument >> deleteDocument', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    const doc = new Map<string, Value>([
      ['id', 1],
      ['test', 'test'],
    ]) as Document;
    await database.createDocument(doc, 'discarded', discardedTransaction);
    await database.deleteDocument(1, 'discarded', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getDocument(1, 'discarded', restored)).toBeUndefined();
  });
  test('restore: deleteDocument >> createDocument', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['id', 1],
      ['test', 'test'],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.deleteDocument(1, 'discarded', discardedTransaction);
    await database.createDocument(doc, 'discarded', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getDocument(1, 'discarded', restored)).toBeDefined();
  });
  test('restore: addField >> deleteField', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['id', 1],
      ['test', 'test'],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.addField('discarded', 1, { name: 'new', value: 1 }, discardedTransaction);
    await database.deleteField('discarded', 1, 'new', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getField('discarded', 1, 'new', restored)).toBeUndefined();
  });
  test('restore: deleteField >> addField', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['id', 1],
      ['test', 'test'],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.addField('discarded', 1, { name: 'new', value: 1 }, setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.deleteField('discarded', 1, 'new', discardedTransaction);
    await database.addField('discarded', 1, { name: 'new', value: 1 }, discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getField('discarded', 1, 'new', restored)).toBeDefined();
  });
  test('restore: addField >> changeFieldValue >> renameTraversableFields >> deleteField', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['id', 1],
      ['test', 'test'],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.addField('discarded', 1, { name: 'new', value: 1 }, discardedTransaction);
    await database.changeFieldValue('discarded', 1, 'new', 2, discardedTransaction);
    await database.renameTraversableFields('discarded', 'new', 'next', discardedTransaction);
    await database.deleteField('discarded', 1, 'next', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getField('discarded', 1, 'new', restored)).toBeUndefined();
  });
  test('restore: changeFieldValue >> renameTraversableFields', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('discarded', setup);
    const doc = new Map<string, Value>([
      ['id', 1],
      ['test', 'test'],
    ]) as Document;
    await database.createDocument(doc, 'discarded', setup);
    await database.addField('discarded', 1, { name: 'new', value: 1 }, setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['discarded']));
    await database.changeFieldValue('discarded', 1, 'new', 10, discardedTransaction);
    await database.renameTraversableFields('discarded', 'new', 'next', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);

    const restored = await database.startTransaction(new Set(['discarded']));
    expect(await database.getField('discarded', 1, 'new', restored)).toBeDefined();
    expect((await database.getField('discarded', 1, 'new', restored))!.value).toBe(1);
    expect(await database.getField('discarded', 1, 'next', restored)).toBeUndefined();
  });
  test('restore: buildHNSWIndex', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('!index', setup);
    for (let i = 0; i++; i < 100) {
      const doc = new Map<string, Value>([
        ['id', i],
        ['test', i.toString()],
      ]) as Document;
      await database.createDocument(doc, '!index', setup);
    }
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['!index']));
    await database.buildHNSWIndex('!index', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);
  });
  test('restore: buildHNSWIndex', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = await Database.openFromBlockfile(blockFile);

    const setup = await database.startTransaction(new Set());
    await database.createEmptyCollection('!index', setup);
    for (let i = 0; i++; i < 100) {
      const doc = new Map<string, Value>([
        ['id', i],
        ['test', i.toString()],
      ]) as Document;
      await database.createDocument(doc, '!index', setup);
    }
    await database.buildHNSWIndex('!index', setup);
    await database.commit(setup);

    const discardedTransaction = await database.startTransaction(new Set(['!index']));
    await database.deleteHNSWIndex('!index', discardedTransaction);

    const commitedTransaction = await database.startTransaction(new Set());
    await database.commit(commitedTransaction);

    dbFile.crash();
    await expect(database.commit(discardedTransaction)).rejects.toThrow();
    await dbFile.open();
    blockFile = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    database = await Database.openFromBlockfile(blockFile);
  });
});

describe('Database: restrict user access', () => {
  let db: Database;
  let transactionID: number | undefined;

  beforeEach(async () => {
    const setup = await setupDatabase();
    db = setup.database;
    transactionID = setup.transactionID;
  });

  test('check permission function', () => {
    const userFlags = new Array<boolean>(MAX_FLAGS).fill(false);
    const collectionFlags = new Array<CollectionPermissionSchema>(MAX_FLAGS).fill({
      valid: false,
      write: false,
      read: false,
    });

    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'write')).toBe(false);
    userFlags[0] = true;
    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'write')).toBe(false);
    collectionFlags[0] = { valid: false, write: false, read: false };
    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'write')).toBe(false);
    collectionFlags[0] = { valid: true, write: false, read: true };
    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'write')).toBe(false);
    collectionFlags[0] = { valid: true, write: true, read: false };
    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'write')).toBe(true);
    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'read')).toBe(false);
    collectionFlags[0] = { valid: false, write: true, read: false };
    collectionFlags[MAX_FLAGS - 1] = { valid: true, write: true, read: false };
    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'write')).toBe(false);
    userFlags[MAX_FLAGS - 1] = true;
    expect(checkCollectionPermission<CollectionPermissionSchema>(collectionFlags, userFlags, 'write')).toBe(true);
  });
  test('add and remove permissions from collection when adding field', async () => {
    const userFlags = new Array<boolean>(MAX_FLAGS).fill(false);
    const userAuth = { admin: false, collectionFlags: userFlags };
    userFlags[1] = true;

    await db.createEmptyCollection('collection1', transactionID);
    await db.createDocument(createDocument(createField('id', 1)), 'collection1', transactionID);
    await expect(
      db.addField('collection1', 1, createField('field1', 2), transactionID, userAuth),
    ).rejects.toThrowError();
    expect((await db.getDocument(1, 'collection1', transactionID))!.size).toEqual(1);

    await db.setCollectionPermission('collection1', 1, 'valid', true, transactionID);
    await db.setCollectionPermission('collection1', 1, 'write', true, transactionID);
    await expect(
      db.addField('collection1', 1, createField('field1', 2), transactionID, userAuth),
    ).resolves.not.toThrow();
    expect((await db.getDocument(1, 'collection1', transactionID))!.size).toEqual(2);

    await db.setCollectionPermission('collection1', 1, 'valid', false, transactionID);
    await expect(
      db.addField('collection1', 1, createField('field2', 2), transactionID, userAuth),
    ).rejects.toThrowError();
    expect((await db.getDocument(1, 'collection1', transactionID))!.size).toEqual(2);

    await db.setCollectionPermission('collection1', 1, 'valid', true, transactionID);
    await db.setCollectionPermission('collection1', 1, 'write', false, transactionID);
    await expect(
      db.addField('collection1', 1, createField('field2', 2), transactionID, userAuth),
    ).rejects.toThrowError();
    expect((await db.getDocument(1, 'collection1', transactionID))!.size).toEqual(2);

    await expect(
      db.setCollectionPermission('non-existant-collection', 1, 'valid', true, transactionID),
    ).rejects.toThrowError();
    await expect(
      db.setCollectionPermission('collection1', MAX_FLAGS, 'valid', true, transactionID),
    ).rejects.toThrowError();
    await expect(db.setCollectionPermission('collection1', -1, 'valid', true, transactionID)).rejects.toThrowError();
  });
  test('Check permissions for all simpleDBMS functions', async () => {
    const userFlagsFalse = new Array<boolean>(MAX_FLAGS).fill(false);
    const userFlagsTrue = new Array<boolean>(MAX_FLAGS).fill(true);
    const uncertifiedUser = { admin: false, collectionFlags: userFlagsFalse };
    const certifiedUser = { admin: true, collectionFlags: userFlagsTrue };
    const db = (await setupDatabase()).database;

    await expect(db.createEmptyCollection('coll', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.createEmptyCollection('coll', transactionID, certifiedUser)).resolves.not.toThrowError();

    await db.setCollectionPermission('coll', 0, 'valid', true, transactionID);
    await db.setCollectionPermission('coll', 0, 'read', true, transactionID);
    await db.setCollectionPermission('coll', 0, 'write', true, transactionID);

    await expect(db.renameCollection('coll', 'Coll', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.renameCollection('coll', 'Coll', transactionID, certifiedUser)).resolves.not.toThrowError();

    await expect(
      db.createDocument(createDocument(createField('id', 1)), 'Coll', transactionID, uncertifiedUser),
    ).rejects.toThrowError();
    await expect(
      db.createDocument(createDocument(createField('id', 1)), 'Coll', transactionID, certifiedUser),
    ).resolves.not.toThrowError();

    await expect(
      db.addField('Coll', 1, createField('field', 2), transactionID, uncertifiedUser),
    ).rejects.toThrowError();
    await expect(
      db.addField('Coll', 1, createField('field', 2), transactionID, certifiedUser),
    ).resolves.not.toThrowError();

    await expect(db.changeFieldValue('Coll', 1, 'field', 3, transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.changeFieldValue('Coll', 1, 'field', 3, transactionID, certifiedUser)).resolves.not.toThrowError();

    await expect(
      db.renameTraversableFields('Coll', 'field', 'Field', transactionID, uncertifiedUser),
    ).rejects.toThrowError();
    await expect(
      db.renameTraversableFields('Coll', 'field', 'Field', transactionID, certifiedUser),
    ).resolves.not.toThrowError();

    await expect(
      db.createCursor(
        'Coll',
        'Field',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        transactionID,
        uncertifiedUser,
      ),
    ).rejects.toThrowError();
    await expect(
      db.createCursor(
        'Coll',
        'Field',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        transactionID,
        certifiedUser,
      ),
    ).resolves.not.toThrowError();

    await expect(db.getCollection('Coll', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.getCollection('Coll', transactionID, certifiedUser)).resolves.not.toThrowError();

    await expect(db.getDocument(1, 'Coll', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.getDocument(1, 'Coll', transactionID, certifiedUser)).resolves.not.toThrowError();

    await expect(db.getField('Coll', 1, 'Field', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.getField('Coll', 1, 'Field', transactionID, certifiedUser)).resolves.not.toThrowError();

    await expect(db.deleteField('Coll', 1, 'Field', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.deleteField('Coll', 1, 'Field', transactionID, certifiedUser)).resolves.not.toThrowError();

    await expect(db.deleteDocument(1, 'Coll', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.deleteDocument(1, 'Coll', transactionID, certifiedUser)).resolves.not.toThrowError();

    await expect(db.deleteCollection('Coll', transactionID, uncertifiedUser)).rejects.toThrowError();
    await expect(db.deleteCollection('Coll', transactionID, certifiedUser)).resolves.not.toThrowError();

    /**
     *  
  getDatabase: 'read',
  getCollectionNames: 'read',
     */
  });
});

// This to skip lines:
/* c8 ignore next */ // this is one line
/* c8 ignore next 2 */ // this is two lines
/* c8 ignore next 2 unreachable */ // this is two lines with explanation of why it is not covered
