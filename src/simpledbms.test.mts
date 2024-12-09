// @author Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date 2024-12-1

import { assert, beforeEach, describe, expect, test } from 'vitest';
import {
  Database,
  MAXIMUM_LENGTH_COLLECTION_NAME,
  MAXIMUM_LENGTH_FIELD_NAME,
  type Document,
  type Field,
  type Value,
} from './simpledbms.mjs';
import { MockFile, RealFile } from './file.mjs';
import { PageTableFile } from './freeblockfile.mjs';
import path from 'node:path';

// Helper functions
const createField = (name: string, value: Value): Field => ({ name, value });
const createDocument = (...fields: Field[]): Document => new Set(fields) as Document;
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
    let document = new Set<Field>() as Document;
    document = document.add(field1).add(field2);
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

    const fieldA: Field = { name: 'id', value: 2 };
    const fieldB: Field = { name: 'id', value: '3' };
    const fieldC: Field = { name: 'id', value: 1 };
    let document2 = new Set<Field>() as Document;
    document2 = document2.add(fieldA).add(field2);
    let document3 = new Set<Field>() as Document;
    document3 = document3.add(fieldB).add(field2);
    let document4 = new Set<Field>() as Document;
    document4 = document4.add(fieldC).add(field2);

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
});
describe('Database: use cases', () => {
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
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
    await database.createDocument(document, 'name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(1);
  });
  test('delete document from collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const fieldId = { name: 'id', value: true };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
      const fieldId = { name: 'id', value: i.toString() };
      const fieldPopulation = { name: 'population', value: i };
      const document = new Set<Field>() as Document;
      document.add(fieldId).add(fieldPopulation);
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
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
    await database.createDocument(document, 'name');
    expect((await database.getDatabase()).size).toEqual(1);
  });
  test('get names of all collections', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
    await database.createDocument(document, 'name');
    expect((await database.getCollectionNames()).size).toEqual(1);
  });
  test('get certain collection', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
    await database.createDocument(document, 'name');
    expect((await database.getCollection('name'))!.name).toEqual('name');
    expect((await database.getCollection('name'))!.documents.size).toEqual(1);
  });
  test('get certain document', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const fieldId = { name: 'id', value: 1 };
    const fieldPopulation = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
    await database.createDocument(document, 'name');
    expect((await database.getDocument(1, 'name'))!.size).toEqual(2);
  });
  test('get certain field', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const fieldId: Field = { name: 'id', value: 1 };
    const fieldPopulation: Field = { name: 'population', value: 'thousand' };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);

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

  test('create document with duplicate id field should fail', async () => {
    const fieldId1 = createField('id', 1);
    const fieldId2 = createField('id', 2);
    const document = createDocument(fieldId1, fieldId2);
    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });

  test('create document with duplicate field should fail', async () => {
    const fieldId = createField('testField', 1);
    const field1 = createField('testField', 2);
    const field2 = createField('id', 2);
    const document = createDocument(fieldId, field1, field2);
    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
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
    expect(updatedDocument).toContainEqual(createField('id', 1));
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
  test('create document with length too big', async () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    for (let i = 0; i < 159; i++) {
      // the amount of fields is determined by brute force testing it
      fields.add({ name: i.toString(), value: i });
    }
    const document = fields;
    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });
  test('add field to document makes document too big', async () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    for (let i = 0; i < 158; i++) {
      // the amount of fields is determined by brute force testing it
      fields.add({ name: i.toString(), value: i });
    }
    const document = fields;
    await database.createDocument(document, 'collection1');
    await expect(database.addField('collection1', 1, { name: 'tooMuch', value: 'tooMuch' })).rejects.toThrow();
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
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    for (let i = 0; i < 158; i++) {
      // the amount of fields is determined by brute force testing it
      fields.add({ name: i.toString(), value: i });
    }
    const document = fields;
    await database.createDocument(document, 'collection1');
    await expect(
      database.changeFieldValue(
        'collection1',
        1,
        '0',
        'thisIsAWayTooLongValueWhichWillResultInTheDocumentBecomingTooBigSoItWillGiveAnError',
      ),
    ).rejects.toThrow();
  });
  test('change non existing field', async () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    for (let i = 0; i < 158; i++) {
      // the amount of fields is determined by brute force testing it
      fields.add({ name: i.toString(), value: i });
    }
    const document = fields;
    await database.createDocument(document, 'collection1');
    await expect(database.changeFieldValue('collection1', 1, 'nonExistingField', 'error')).rejects.toThrow();
  });
  test('change non existing field', async () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    for (let i = 0; i < 158; i++) {
      // the amount of fields is determined by brute force testing it
      fields.add({ name: i.toString(), value: i });
    }
    const document = fields;
    await database.createDocument(document, 'collection1');
    await expect(database.changeFieldValue('collection1', 1, 'nonExistingField', 'error')).rejects.toThrow();
  });
  test('change name of field of document makes document too big', async () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    for (let i = 0; i < 158; i++) {
      // the amount of fields is determined by brute force testing it
      fields.add({ name: i.toString(), value: i });
    }
    const document = fields;
    await database.createDocument(document, 'collection1');

    await database.renameTraversableFields('collection1', '0', 'abcdefghijklmnopqrst');
    await expect(database.renameTraversableFields('collection1', '1', 'differentNameSameLen')).rejects.toThrow();
  });
  test('get document of non existing collection', async () => {
    await expect(
      database.getDocument('nonExistingCollection', 'nonExistingIdButDoesntMatterForThisTest'),
    ).rejects.toThrow();
  });
  test('get non existing field of document', () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    expect(() => Database.getFieldOfDocument(fields, 'nonExistingField')).toThrow();
  });
  test('create document with empty field names', async () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    fields.add({ name: '', value: 1 });
    const document = fields;
    await expect(database.createDocument(document, 'collection1')).rejects.toThrow();
  });
  test('create document with too long field names', async () => {
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    fields.add({
      name: 'thisNameIsJustWayTooLongToAllowAsFieldNameSoItShouldThrowAnErrorWhenADcoumentIsCreatedWithThisNameAsFieldName',
      value: 1,
    });
    const document = fields;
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
    const fields: Set<Field> = new Set<Field>();
    fields.add({ name: 'id', value: 1 });
    fields.add({
      name: 'thisNameIsJustWayTooLongToAllowAsFieldNameSoItShouldThrowAnErrorWhenADcoumentIsCreatedWithThisNameAsFieldName',
      value: 1,
    });
    const document = fields;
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

    const fieldId = { name: 'id', value: '1' };
    const fieldPopulation = { name: 'population', value: 1 };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
  test('different end values of cursor object', async () => {
    const file = new MockFile();
    await file.open();
    const database = await Database.open(file);
    await database.createEmptyCollection('name');

    const fieldId = { name: 'id', value: '1' };
    const fieldPopulation = { name: 'population', value: 1 };
    const document = new Set<Field>() as Document;
    document.add(fieldId).add(fieldPopulation);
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
        const field = { name: 'id', value: j.toString() };
        const doc = new Set<Field>();
        doc.add(field);
        await database.createDocument(doc, i.toString());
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
});

// This to skip lines:
/* c8 ignore next */ // this is one line
/* c8 ignore next 2 */ // this is two lines
/* c8 ignore next 2 unreachable */ // this is two lines with explanation of why it is not covered
