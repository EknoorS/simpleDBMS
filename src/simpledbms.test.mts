// @author Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date 2024-12-1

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
  return { dbFile, database };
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
    await database.createEmptyCollection('name');
    await database.createDocument(document, 'name');
    const d = await database.getDatabase();
    expect(d).toHaveLength(1);
    const c = await database.getCollection('name');
    expect(c).toBeDefined();
    expect(c!.documents).toHaveLength(1);
    c!.documents.forEach((doc) => expect(doc).toEqual(document));
    expect(c!.name).toEqual('name');
    await expect(database.getCollection('nonExistingCollection')).resolves.toBeUndefined();

    const doc = await database.getDocument(1, 'name');
    expect(doc).toBeDefined();
    expect(Database.getFieldOfDocument(doc!, field1.name)).toEqual(field1);
    expect(Database.getFieldOfDocument(doc!, field2.name)).toEqual(field2);
    await expect(database.getDocument(2, 'name')).resolves.toBeUndefined();

    const f = await database.getField('name', 1, 'size');
    expect(f).toBeDefined();
    expect(f).toEqual(field2);
    await expect(database.getField('name', 1, 'nonExistingField')).resolves.toBeUndefined();

    const document2 = new Map<string, Value>() as Document;
    document2.set('id', 2);
    document2.set('size', 3980);

    const document3 = new Map<string, Value>() as Document;
    document3.set('id', '3');
    document3.set('size', 3980);

    const document4 = new Map<string, Value>() as Document;
    document4.set('id', 1);
    document4.set('size', 3980);

    await database.createDocument(document2, 'name');
    await database.createDocument(document3, 'name');
    await expect(database.createDocument(document4, 'name')).rejects.toThrowError(); // Field with id "1" already exists

    await database.changeFieldValue('name', 1, 'size', 5);
    const f1 = await database.getField('name', 1, 'size');
    expect(f1).toBeDefined();
    expect(f1!.value).toEqual(5);

    await database.renameTraversableFields('name', 'size', 'length');
    const f2 = await database.getField('name', 2, 'length');
    const f3 = await database.getField('name', '3', 'length');
    expect(f2!.value).toEqual(3980);
    expect(f3!.value).toEqual(3980);

    expect(await database.createCursor('name', 'length', { value: 0, id: false }, undefined, true)).toBeDefined();

    await database.deleteField('name', 2, 'length');
    await expect(database.getField('name', 2, 'size')).resolves.toBeUndefined();
    await expect(database.deleteField('name', 2, 'id')).rejects.toThrowError();

    await database.addField('name', 2, field2);
    const f4 = await database.getField('name', 2, 'size');
    expect(f4!.value).toEqual(3980);

    await database.deleteDocument(2, 'name');
    const collection = await database.getCollection('name');
    expect(collection).not.toContain(document2); // TODO: deeply check, because it will not contain the pointer anyway

    await database.renameCollection('name', 'newName');
    await expect(database.getCollection('name')).resolves.toBeUndefined();
    expect(await database.getCollection('newName')).toBeDefined();

    await database.deleteCollection('newName');
    await expect(database.getCollection('newName')).resolves.toBeUndefined();
    expect(await database.getDatabase()).toHaveLength(0);

    await database.commit();
  });

  test('create document larger than 1 block', async () => {
    const setup = await setupDatabase();
    const database = setup.database;
    await database.createEmptyCollection('collection1');
    const doc = new Map<string, Value>();
    doc.set('id', 1);
    for (let j = 1; j <= 2000; j++) {
      doc.set(j.toString(), j);
    }
    await database.createDocument(doc, 'collection1');

    const receivedDoc = await database.getDocument(1, 'collection1');
    expect(receivedDoc!.size).toEqual(2001);
    expect(receivedDoc).toStrictEqual(doc);
    const receivedField = await database.getField('collection1', 1, '2000');
    expect(receivedField?.value).toEqual(2000);
  });
});
describe.sequential('Database: use cases', () => {
  test('create a database', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    expect(await database.getCollectionNames()).toHaveLength(0);
  });
  test('open an existing database', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('testCollection');
    expect(await database.getCollectionNames()).toHaveLength(1);
    await database.commit();
    await dbFile.sync();
    await dbFile.close();
    // simulating closing and later reopening the file
    await dbFile.open();

    const newDatabase = await Database.open(dbFile);
    expect(await newDatabase.getCollectionNames()).toHaveLength(1);
    expect(await newDatabase.getCollectionNames()).toContain('testCollection');
  });
  test('create empty collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    expect(await database.getCollectionNames()).toContain('name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(0);
  });
  test('add document to collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(1);
  });
  test('delete document from collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', true);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(1);
    await database.deleteDocument(true, 'name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(0);
  });
  test('create Cursor object of given traversable field in given collection', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);
    await database.createEmptyCollection('name');

    for (let i = 1; i < 10; i++) {
      const document = new Map<string, Value>() as Document;
      document.set('id', i.toString());
      document.set('population', i);
      await database.createDocument(document, 'name');
    }
    const cursor1 = await database.createCursor('name', 'population', { value: 3, id: false }, undefined, true); //with starting value + with traversing order (from low to high values)
    expect(cursor1).toBeDefined();
    expect(cursor1.isDoneTraversing()).toBe(false);
    let retrieveDocument = await cursor1.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('3'); // false < '3' => starting at '3'
    await cursor1.advanceCursor();
    retrieveDocument = await cursor1.retrieveDocument();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('4');
    for (let i = 5; i <= 10; i++) await cursor1.advanceCursor();
    expect(await cursor1.retrieveDocument()).toBeUndefined();
    expect(cursor1.isDoneTraversing()).toBe(true);

    const cursor2 = await database.createCursor('name', 'population', { value: 10, id: false }, undefined, false); //with starting value + with traversing order (from high to low values)
    retrieveDocument = await cursor2.retrieveDocument();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'population').value).toEqual(9);

    const cursor3 = await database.createCursor('name', 'population', { value: 0, id: false }, undefined, true); //with starting value + with no traversing order (should have same behavior as cursor1)
    expect(cursor3).toBeDefined();
    expect(cursor3.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor3.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor3.advanceCursor();
    expect(cursor3.isDoneTraversing()).toBe(true);
    expect(await cursor3.retrieveDocument()).toBeUndefined();

    const cursor4 = await database.createCursor('name', 'population', undefined, undefined, true); //with no starting value + with traversing order (from low to high values)
    expect(cursor4).toBeDefined();
    expect(cursor4.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor4.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor4.advanceCursor();
    expect(cursor4.isDoneTraversing()).toBe(true);
    expect(await cursor4.retrieveDocument()).toBeUndefined();

    const cursor5 = await database.createCursor('name', 'population', undefined, undefined, false); //with no starting value + with traversing order (from high to low values)
    retrieveDocument = await cursor5.retrieveDocument();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'population').value).toEqual(9);

    const cursor6 = await database.createCursor('name', 'population', undefined, undefined, true); //with no starting value + with no traversing order (should have same behavior as cursor4)
    expect(cursor6).toBeDefined();
    expect(cursor6.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor6.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor6.advanceCursor();
    expect(cursor6.isDoneTraversing()).toBe(true);
    expect(await cursor6.retrieveDocument()).toBeUndefined();

    const cursor7 = await database.createCursor('name', 'population', undefined, { value: 7, id: false }, undefined); //with end value + with no traversing order (from low to high values)
    expect(cursor7).toBeDefined();
    expect(cursor7.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor7.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 5; i++) await cursor7.advanceCursor();
    expect(cursor7.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor7.retrieveDocument();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('6');
    await cursor7.advanceCursor();
    expect(cursor7.isDoneTraversing()).toBe(true);
    expect(await cursor7.retrieveDocument()).toBeUndefined();

    const cursor8 = await database.createCursor(
      'name',
      'population',
      { value: 5, id: false },
      { value: 2, id: 'aaaaaaaaaaaaaaaaa' },
      false,
    ); //with end value + with traversing order (from low to high values)
    expect(cursor8).toBeDefined();
    expect(cursor8.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor8.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('4');
    await cursor8.advanceCursor();
    expect(cursor8.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor8.retrieveDocument();
    assert(retrieveDocument);
    expect(Database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('3');
    await cursor8.advanceCursor();
    expect(cursor8.isDoneTraversing()).toBe(true);
    expect(await cursor8.retrieveDocument()).toBeUndefined();
  });
  test('delete document from collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(1);
    await database.deleteDocument(1, 'name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(0);
  });
  test('commit', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const blockFile = await PageTableFile.open(dbFile);
    const database = Database.openFromBlockfile(blockFile);
    await database.createEmptyCollection('name');
    await database.createDocument(createDocument(createField('id', 0)), 'name');
    await database.commit();

    // check that changes have been saved
    const blockFile2 = await PageTableFile.open(dbFile);
    const database2 = Database.openFromBlockfile(blockFile2);
    expect(await database2.getCollectionNames()).toContain('name');
    expect(await database2.getDocument(0, 'name')).toBeDefined();
    await database2.createDocument(createDocument(createField('id', 1)), 'name');

    // check that uncommitted changes are not saved

    const blockFile3 = await PageTableFile.open(dbFile, undefined, undefined, undefined, true);
    const database3 = Database.openFromBlockfile(blockFile3);
    expect(await database3.getDocument(1, 'name')).toBeUndefined();
  });
  test('test crash consistency', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    let blockFile = await PageTableFile.open(dbFile);
    let database = Database.openFromBlockfile(blockFile);
    await database.createEmptyCollection('name');
    await database.createDocument(createDocument(createField('id', 1)), 'name');
    await database.addField('name', 1, { name: 'field', value: 'oldValue' });
    await database.commit();

    await database.changeFieldValue('name', 1, 'field', 'newValue');
    dbFile.crash();
    blockFile = await PageTableFile.open(dbFile);
    database = Database.openFromBlockfile(blockFile);
    expect((await database.getField('name', 1, 'field'))?.value).not.toBe('newValue');
    expect((await database.getField('name', 1, 'field'))?.value).toBe('oldValue');
  });
  test('delete collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    expect(await database.getCollectionNames()).toContain('name');
    await database.deleteCollection('name');
    expect(await database.getCollectionNames()).not.toContain('name');
  });
  test('rename collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    expect(await database.getCollectionNames()).toContain('name');
    await database.renameCollection('name', 'newName');
    expect(await database.getCollectionNames()).not.toContain('name');
    expect(await database.getCollectionNames()).toContain('newName');
  });
  test('add field to given document', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getDocument(1, 'name'))!.size).toEqual(2);
    const fieldCity = { name: 'city', value: 'Tessenderlo' };
    await database.addField('name', 1, fieldCity);
    expect((await database.getDocument(1, 'name'))!.size).toEqual(3);
  });
  test('delete field of given document', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getDocument(1, 'name'))!.size).toEqual(2);
    const fieldCity = { name: 'city', value: 'Tessenderlo' };
    await database.addField('name', 1, fieldCity);
    expect((await database.getDocument(1, 'name'))!.size).toEqual(3);
    await database.deleteField('name', 1, 'city');
    expect((await database.getDocument(1, 'name'))!.size).toEqual(2);
  });
  test('change field value of given document', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getField('name', 1, 'population'))!.value).toEqual('thousand');
    await database.changeFieldValue('name', 1, 'population', 3980);
    expect((await database.getField('name', 1, 'population'))!.value).not.toEqual('thousand');
    expect((await database.getField('name', 1, 'population'))!.value).toEqual(3980);
  });
  test('rename fields in a given collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect(await database.getField('name', 1, 'population')).toBeDefined();
    await database.renameTraversableFields('name', 'population', 'inwonersaantal');
    expect(await database.getField('name', 1, 'inwonersaantal')).toBeDefined();
    await expect(database.getField('name', 1, 'population')).resolves.toBeUndefined();
  });
  test('get database', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getDatabase()).size).toEqual(1);
  });
  test('get names of all collections', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getCollectionNames()).size).toEqual(1);
  });
  test('get certain collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getCollection('name'))!.name).toEqual('name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(1);
  });
  test('get certain document', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');
    await database.createDocument(document, 'name');
    expect((await database.getDocument(1, 'name'))!.size).toEqual(2);
  });
  test('get certain field', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const document = new Map<string, Value>() as Document;
    document.set('id', 1);
    document.set('population', 'thousand');

    await database.createDocument(document, 'name');
    expect((await database.getField('name', 1, 'population'))!.value).toEqual('thousand');
    expect((await database.getCollection('name'))!.documents.size).toEqual(1);
  });
});
describe('Database: edge cases', () => {
  let database: Database;

  beforeEach(async () => {
    const setup = await setupDatabase();
    database = setup.database;
    await database.createEmptyCollection('collection1');
  });

  test('creating two documents with same id should fail', async () => {
    const fieldId1 = createField('id', 1);
    const fieldId2 = createField('id', 1);
    const document1 = createDocument(fieldId1);
    const document2 = createDocument(fieldId2);
    await database.createDocument(document1, 'collection1');
    await expect(database.createDocument(document2, 'collection1')).rejects.toThrow();
  });
  test('should handle large data without crashing', async () => {
    // TODO: this test is difficult with MockFile because it's not that large
    // ???
  });

  test('retrieving non-existing document should return undefined', async () => {
    const nonExistingId = 'nonexistent';
    await expect(database.getDocument(nonExistingId, 'collection1')).resolves.toBeUndefined();
  });

  test('adding an existing field to a document should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');

    await expect(database.addField('collection1', 1, createField('name', 'test2'))).rejects.toThrow();
  });

  test('deleting non-existing document should fail', async () => {
    const nonExistingId = 'nonexistent';
    await expect(database.deleteDocument(nonExistingId, 'collection1')).rejects.toThrow();
  });

  test('renaming non-existing collection should fail', async () => {
    await expect(database.renameCollection('nonexistent', 'newName')).rejects.toThrow();
  });

  test('trying to add a field to a deleted document should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');
    await database.deleteDocument(1, 'collection1');

    await expect(database.addField('collection1', 1, createField('field', 'value'))).rejects.toThrow();
  });

  test('creating a collection with an empty name should fail', async () => {
    await expect(database.createEmptyCollection('')).rejects.toThrow();
  });

  test('creating a collection with a name exceeding maximum length should fail', async () => {
    const longName = 'a'.repeat(MAXIMUM_LENGTH_COLLECTION_NAME + 1);
    await expect(database.createEmptyCollection(longName)).rejects.toThrow();
  });

  test('adding a field with an empty name to a document should fail', async () => {
    const invalidField = createField('', 'value');
    const document = createDocument(invalidField);

    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });

  test('adding a field with a name exceeding maximum length should fail', async () => {
    const longFieldName = 'a'.repeat(MAXIMUM_LENGTH_FIELD_NAME + 1);
    const invalidField = createField(longFieldName, 'value');
    const document = createDocument(invalidField);

    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });

  test('creating a document with no fields should fail', async () => {
    const emptyDocument = createDocument();
    await expect(database.createDocument(emptyDocument, 'collection1')).rejects.toThrow();
  });

  test('creating a document without "id" field should fail', async () => {
    const document = createDocument(createField('test', 'name'));
    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });

  test('retrieving a field from a document with a non-existing field name should return undefined', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');

    await expect(database.getField('collection1', 1, 'nonexistentField')).resolves.toBeUndefined();
  });

  test('renaming a field to an already existing field name should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');

    await expect(database.renameTraversableFields('collection1', 'id', 'name')).rejects.toThrow();
  });

  test('deleting a field from a document should not affect other fields', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');

    await expect(database.deleteField('collection1', 1, 'name')).resolves.not.toThrow();
    const updatedDocument = await database.getDocument(1, 'collection1');
    expect(updatedDocument).not.toContainEqual(createField('name', 'test'));
    expect(updatedDocument?.has('id')).toBe(true);
    expect(updatedDocument?.get('id')).toBe(1);
  });

  test('adding a collection after deletion should create a new collection', async () => {
    await database.deleteCollection('collection1');

    await expect(database.createEmptyCollection('collection1')).resolves.not.toThrow();
    const collectionNames = await database.getCollectionNames();
    expect(collectionNames).toContain('collection1');
  });

  test('retrieving a collection after deletion should return undefined', async () => {
    await database.deleteCollection('collection1');

    await expect(database.getCollection('collection1')).resolves.toBeUndefined();
  });

  test('creating duplicate collections should fail', async () => {
    await expect(database.createEmptyCollection('collection1')).rejects.toThrow();
  });

  test('cursor traversal beyond limits should return undefined', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');
    const cursor = await database.createCursor('collection1', 'id', { value: 1, id: 1 }, undefined, true);
    await cursor.advanceCursor();
    await expect(cursor.retrieveDocument()).resolves.toBeUndefined();
  });

  test('committing concurrently should not throw errors', async () => {
    await expect(Promise.all([database.commit(), database.commit()])).resolves.not.toThrow();
  });

  test('circular field renaming should fail', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');
    await expect(database.renameTraversableFields('collection1', 'name', 'id')).rejects.toThrow();
  });

  test('adding a field with a duplicate name differing only by case should not fail', async () => {
    const document = createDocument(createField('id', 1), createField('Name', 'test'));
    await database.createDocument(document, 'collection1');
    await expect(database.addField('collection1', 1, createField('name', 'test2'))).resolves.not.toThrow();
  });
  test('create document with length bigger than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 359; i++) document.set(i.toString(), i);

    await database.createDocument(document, 'collection1');
    const doc = await database.getDocument(1, 'collection1');
    for (let i = 0; i < 359; i++) expect(doc?.get(i.toString())).toEqual(i);
  });
  test('add field to document makes document bigger than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 358; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1');
    const field = { name: 'tooMuch', value: 'tooMuch' };
    await expect(database.addField('collection1', 1, field)).rejects.toThrow();
  });
  test('rename collection with wrong new name', async () => {
    await expect(database.renameCollection('collection1', '')).rejects.toThrow();
  });
  test('add traversable fields to already existing traversable field in the collection', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    const doc2 = createDocument({ name: 'id', value: 2 });
    await database.createDocument(doc1, 'collection1');
    await database.createDocument(doc2, 'collection1');
    await database.addField('collection1', 1, { name: 'traversableField', value: '5' });
    await database.addField('collection1', 2, { name: 'traversableField', value: '6' });
  });
  test('deleting a non existing field', async () => {
    const document = createDocument(createField('id', 1), createField('name', 'test'));
    await database.createDocument(document, 'collection1');
    await expect(database.deleteField('collection1', 1, 'nonExistingField')).rejects.toThrow();
  });
  test('change value of field of document makes document too big', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 158; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1');
    await expect(
      database.changeFieldValue('collection1', 1, '0', 'x'.repeat(MAXIMUM_LENGTH_FIELD_VALUE + 1)),
    ).rejects.toThrow();
  });
  test('change non existing field', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 358; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1');
    await expect(database.changeFieldValue('collection1', 1, 'nonExistingField', 'error')).rejects.toThrow();
  });
  test('change non existing field', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 158; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1');
    await expect(database.changeFieldValue('collection1', 1, 'nonExistingField', 'error')).rejects.toThrow();
  });
  test('change name of field of document makes document longer than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determinded by brute force testing
    for (let i = 0; i < 358; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1');
    await expect(database.renameTraversableFields('collection1', '1', 'differentNameSameLen')).rejects.toThrow();
  });
  test('get document of non existing collection', async () => {
    await expect(
      database.getDocument('nonExistingCollection', 'nonExistingIdButDoesntMatterForThisTest'),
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

    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });
  test('create document with too long field names', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    document.set(
      'thisNameIsJustWayTooLongToAllowAsFieldNameSoItShouldThrowAnErrorWhenADcoumentIsCreatedWithThisNameAsFieldName',
      1,
    );
    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });
  test('create cursor of non traversable field', async () => {
    await expect(database.createCursor('collection1', '_nonTraversableField')).rejects.toThrow();
  });
  test('create cursor of non existing collection', async () => {
    await expect(database.createCursor('nonExistingCollection', 'nonExistingField')).rejects.toThrow();
  });
  test('create cursor of non existing field', async () => {
    await expect(database.createCursor('collection1', 'nonExistingField')).rejects.toThrow();
  });
  test('create document with collection name empty or too long or non existing', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    document.set(
      'thisNameIsJustWayTooLongToAllowAsFieldNameSoItShouldThrowAnErrorWhenADcoumentIsCreatedWithThisNameAsFieldName',
      1,
    );
    await expect(database.createDocument(document, '')).rejects.toThrow();
    await expect(
      database.createDocument(
        document,
        'thisNameIsJustWayTooLongToAllowAsCollectionNameSoItShouldThrowAnErrorWhenADcoumentIsCreatedWithThisNameAsCollectionName',
      ),
    ).rejects.toThrow();
    await expect(database.createDocument(document, 'nonExistingName')).rejects.toThrow();
  });
  test('delete collection with non existing collection name', async () => {
    await expect(database.deleteCollection('nonExistingName')).rejects.toThrow();
  });
  test('add field with wrong name (id or too long or empty)', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await expect(database.addField('collection1', 1, { name: 'id', value: '5' })).rejects.toThrow();
    await expect(database.addField('collection1', 1, { name: '', value: '5' })).rejects.toThrow();
    await expect(
      database.addField('collection1', 1, {
        name: 'thisNameIsJustWayTooLongToAllowAsFieldNameSoItShouldThrowAnErrorWhenADcoumentIsCreatedWithThisNameAsFieldName',
        value: '5',
      }),
    ).rejects.toThrow();
  });
  test('add non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: '5' });
  });
  test('delete field from non existing document', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await expect(database.deleteField('collection1', 'nonExistingId', '_nonTraversableField')).rejects.toThrow();
  });
  test('delete non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: 1 });
    await database.deleteField('collection1', 1, '_nonTraversableField');
  });
  test('delete non existing field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await expect(database.deleteField('collection1', 1, 'nonExistingField')).rejects.toThrow();
  });
  test('change id field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await expect(database.changeFieldValue('collection1', 1, 'id', 2)).rejects.toThrow();
  });
  test('change field from non existing document', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await expect(database.changeFieldValue('collection1', 2, 'field', 2)).rejects.toThrow();
  });
  test('change non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: 1 });
    await database.changeFieldValue('collection1', 1, '_nonTraversableField', 2);
  });
  test('rename non traversable field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await database.addField('collection1', 1, { name: '_nonTraversableField', value: 1 });
    await expect(database.renameTraversableFields('collection1', '_nonTraversableField', 'newName')).rejects.toThrow();
  });
  test('rename field with illegal new name', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await database.addField('collection1', 1, { name: 'field', value: 1 });
    await expect(database.renameTraversableFields('collection1', 'field', '')).rejects.toThrow();
    await expect(
      database.renameTraversableFields(
        'collection1',
        'field',
        'thisNameIsJustWayTooLongToAllowAsFieldNameSoItShouldThrowAnErrorWhenADcoumentIsCreatedWithThisNameAsFieldName',
      ),
    ).rejects.toThrow();
  });
  test('rename non existing field', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await database.addField('collection1', 1, { name: 'field', value: 1 });
    await expect(database.renameTraversableFields('collection1', 'nonExistingField', 'validName')).rejects.toThrow();
  });
  test('trying to retreive document from cursor that is done traversing', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);
    await database.createEmptyCollection('name');

    const document = new Map<string, Value>();
    document.set('id', '1');
    document.set('population', 1);
    await database.createDocument(document, 'name');

    const cursor1 = await database.createCursor('name', 'population', { value: 3, id: false }, undefined, true); //with starting value + with traversing order (from low to high values)
    expect(cursor1).toBeDefined();
    expect(cursor1.isDoneTraversing()).toBe(false);
    const retrieveDocument = await cursor1.retrieveDocument();
    expect(retrieveDocument).toBeUndefined();
    expect(cursor1.isDoneTraversing()).toBe(true);
  });
  test('add field with empty name', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await expect(database.addField('collection1', 1, { name: '', value: 1 })).rejects.toThrow();
    await expect(database.addField('collection1', 1, { name: 'notEmpty', value: '' })).rejects.toThrow();
  });
  test('add field with empty name', async () => {
    const doc1 = createDocument({ name: 'id', value: 1 });
    await database.createDocument(doc1, 'collection1');
    await expect(database.renameTraversableFields('collection1', '_oldnameDoesntExist', 'ja')).rejects.toThrow();
  });
  test('different end values of cursor object', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);
    await database.createEmptyCollection('name');

    const document = new Map<string, Value>();
    document.set('id', '1');
    document.set('population', 1);
    await database.createDocument(document, 'name');

    const cursor1 = await database.createCursor('name', 'population', undefined, { value: 3, id: false }, true);
    const cursor2 = await database.createCursor('name', 'population', undefined, { value: 3, id: false }, true);
    const cursor3 = await database.createCursor('name', 'population', undefined, { value: 3, id: '0' }, true);
    expect(cursor1).toBeDefined();
    expect(cursor2).toBeDefined();
    expect(cursor3).toBeDefined();
    await cursor1.advanceCursor();
    await cursor2.advanceCursor();
    await cursor3.advanceCursor();
  });
  test('different end values of cursor object', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);

    for (let i = 0; i < 20; i++) {
      await database.createEmptyCollection(i.toString());

      for (let j = 0; j < 20; j++) {
        const document = new Map<string, Value>();
        document.set('id', j.toString());
        await database.createDocument(document, i.toString());
      }
    }
    await database.visualizeBTrees();
  });
  test('create delete repeat', async () => {
    const filePath = path.join(__dirname, 'bench-file-1.test');
    const file = new RealFile(filePath);
    await file.create();
    await file.truncate(0);

    const database = await Database.open(file);

    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');

    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');

    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');

    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
    await database.createEmptyCollection('collection1');
    await database.deleteCollection('collection1');
  });
  test('modify document (originally 2 blocks) makes document longer than 2 blocks', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determined by brute force testing
    for (let i = 0; i < 700; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1');
    await expect(database.renameTraversableFields('collection1', '0', '0' + 'x'.repeat(27))).rejects.toThrow();
  });
  test('modify document (originally 2 blocks) makes document smaller than 1 block and later bigger than 1 block', async () => {
    const document = new Map<string, Value>();
    document.set('id', 1);
    // the amount here is determined by brute force testing
    for (let i = 0; i < 400; i++) document.set(i.toString(), i);
    await database.createDocument(document, 'collection1');
    for (let i = 0; i < 399; i++) await database.deleteField('collection1', 1, i.toString());
    // the amount here is determined by brute force testing, as you can see: adding fields one by one is less memory efficient than creating a big document from the beginning
    for (let i = 0; i < 399; i++) await database.addField('collection1', 1, { name: i.toString(), value: i });
  });
});

describe('Database: restrict user access', () => {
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
    userFlags[0] = true;
    const userAuth = { admin: false, collectionFlags: userFlags };
    const db = (await setupDatabase()).database;
    await db.createEmptyCollection('collection1');
    await db.createDocument(createDocument(createField('id', 1)), 'collection1');
    await expect(db.addField('collection1', 1, createField('field1', 2), userAuth)).rejects.toThrowError();
    expect((await db.getDocument(1, 'collection1'))!.size).toEqual(1);

    await db.setCollectionPermission('collection1', 0, 'valid', true);
    await db.setCollectionPermission('collection1', 0, 'write', true);
    await expect(db.addField('collection1', 1, createField('field1', 2), userAuth)).resolves.not.toThrow();
    expect((await db.getDocument(1, 'collection1'))!.size).toEqual(2);

    await db.setCollectionPermission('collection1', 0, 'valid', false);
    await expect(db.addField('collection1', 1, createField('field2', 2), userAuth)).rejects.toThrowError();
    expect((await db.getDocument(1, 'collection1'))!.size).toEqual(2);

    await db.setCollectionPermission('collection1', 0, 'valid', true);
    await db.setCollectionPermission('collection1', 0, 'write', false);
    await expect(db.addField('collection1', 1, createField('field2', 2), userAuth)).rejects.toThrowError();
    expect((await db.getDocument(1, 'collection1'))!.size).toEqual(2);

    await expect(db.setCollectionPermission('non-existant-collection', 0, 'valid', true)).rejects.toThrowError();
    await expect(db.setCollectionPermission('collection1', MAX_FLAGS, 'valid', true)).rejects.toThrowError();
    await expect(db.setCollectionPermission('collection1', -1, 'valid', true)).rejects.toThrowError();
  });
  test('Check permissions for all simpleDBMS functions', async () => {
    const userFlagsFalse = new Array<boolean>(MAX_FLAGS).fill(false);
    const userFlagsTrue = new Array<boolean>(MAX_FLAGS).fill(true);
    const uncertifiedUser = { admin: false, collectionFlags: userFlagsFalse };
    const certifiedUser = { admin: true, collectionFlags: userFlagsTrue };
    const db = (await setupDatabase()).database;

    await expect(db.createEmptyCollection('coll', uncertifiedUser)).rejects.toThrowError();
    await expect(db.createEmptyCollection('coll', certifiedUser)).resolves.not.toThrowError();

    await db.setCollectionPermission('coll', 0, 'valid', true);
    await db.setCollectionPermission('coll', 0, 'read', true);
    await db.setCollectionPermission('coll', 0, 'write', true);

    await expect(db.renameCollection('coll', 'Coll', uncertifiedUser)).rejects.toThrowError();
    await expect(db.renameCollection('coll', 'Coll', certifiedUser)).resolves.not.toThrowError();

    await expect(
      db.createDocument(createDocument(createField('id', 1)), 'Coll', uncertifiedUser),
    ).rejects.toThrowError();
    await expect(
      db.createDocument(createDocument(createField('id', 1)), 'Coll', certifiedUser),
    ).resolves.not.toThrowError();

    await expect(db.addField('Coll', 1, createField('field', 2), uncertifiedUser)).rejects.toThrowError();
    await expect(db.addField('Coll', 1, createField('field', 2), certifiedUser)).resolves.not.toThrowError();

    await expect(db.changeFieldValue('Coll', 1, 'field', 3, uncertifiedUser)).rejects.toThrowError();
    await expect(db.changeFieldValue('Coll', 1, 'field', 3, certifiedUser)).resolves.not.toThrowError();

    await expect(db.renameTraversableFields('Coll', 'field', 'Field', uncertifiedUser)).rejects.toThrowError();
    await expect(db.renameTraversableFields('Coll', 'field', 'Field', certifiedUser)).resolves.not.toThrowError();

    await expect(
      db.createCursor('Coll', 'Field', undefined, undefined, undefined, undefined, uncertifiedUser),
    ).rejects.toThrowError();
    await expect(
      db.createCursor('Coll', 'Field', undefined, undefined, undefined, undefined, certifiedUser),
    ).resolves.not.toThrowError();

    await expect(db.getCollection('Coll', uncertifiedUser)).rejects.toThrowError();
    await expect(db.getCollection('Coll', certifiedUser)).resolves.not.toThrowError();

    await expect(db.getDocument(1, 'Coll', uncertifiedUser)).rejects.toThrowError();
    await expect(db.getDocument(1, 'Coll', certifiedUser)).resolves.not.toThrowError();

    await expect(db.getField('Coll', 1, 'Field', uncertifiedUser)).rejects.toThrowError();
    await expect(db.getField('Coll', 1, 'Field', certifiedUser)).resolves.not.toThrowError();

    await expect(db.deleteField('Coll', 1, 'Field', uncertifiedUser)).rejects.toThrowError();
    await expect(db.deleteField('Coll', 1, 'Field', certifiedUser)).resolves.not.toThrowError();

    await expect(db.deleteDocument(1, 'Coll', uncertifiedUser)).rejects.toThrowError();
    await expect(db.deleteDocument(1, 'Coll', certifiedUser)).resolves.not.toThrowError();

    await expect(db.deleteCollection('Coll', uncertifiedUser)).rejects.toThrowError();
    await expect(db.deleteCollection('Coll', certifiedUser)).resolves.not.toThrowError();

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
