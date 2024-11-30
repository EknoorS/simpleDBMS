// @author Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date 2024-11-29

import { assert, describe, expect, test } from 'vitest';
import { Database, type Document, type Field } from './simpledbms.mjs';
import { MockFile } from './file.mjs';
describe.each([Database])('Database: minimal requirements', () => {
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
    expect(c.documents).toHaveLength(1);
    c.documents.forEach((doc) => expect(doc).toEqual(document));
    expect(c.name).toEqual('name');
    await expect(database.getCollection('nonExistingCollection')).rejects.toThrowError();

    const doc = await database.getDocument(1, 'name');
    expect(doc).toBeDefined();
    expect(database.getFieldOfDocument(doc, field1.name)).toEqual(field1);
    expect(database.getFieldOfDocument(doc, field2.name)).toEqual(field2);
    await expect(database.getDocument(2, 'name')).rejects.toThrowError();

    const f = await database.getField('name', 1, 'size');
    expect(f).toBeDefined();
    expect(f).toEqual(field2);
    await expect(database.getField('name', 1, 'nonExistingField')).rejects.toThrowError();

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
    expect(f1.value).toEqual(5);

    await database.renameTraversableFields('name', 'size', 'length');
    const f2 = await database.getField('name', 2, 'length');
    const f3 = await database.getField('name', '3', 'length');
    expect(f2.value).toEqual(3980);
    expect(f3.value).toEqual(3980);

    expect(database.createCursor('name', 'length', { value: 0, id: false }, true)).toBeDefined();

    await database.deleteField('name', 2, 'length');
    await expect(database.getField('name', 2, 'size')).rejects.toThrowError();
    await expect(database.deleteField('name', 2, 'id')).rejects.toThrowError();

    await database.addField('name', 2, field2);
    const f4 = await database.getField('name', 2, 'size');
    expect(f4.value).toEqual(3980);

    await database.deleteDocument(2, 'name');
    const collection = await database.getCollection('name');
    expect(collection).not.toContain(document2); // TODO: deeply check, because it will not contain the pointer anyway

    await database.renameCollection('name', 'newName');
    await expect(database.getCollection('name')).rejects.toThrowError();
    expect(await database.getCollection('newName')).toBeDefined();

    await database.deleteCollection('newName');
    await expect(database.getCollection('newName')).rejects.toThrowError();
    expect(await database.getDatabase()).toHaveLength(0);

    await database.commit();
  });
});
describe.each([Database])('Database: use cases', () => {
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
    expect((await database.getCollection('name')).documents.size).toEqual(0);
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
    expect((await database.getCollection('name')).documents.size).toEqual(1);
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
    expect((await database.getCollection('name')).documents.size).toEqual(1);
    await database.deleteDocument(true, 'name');
    expect((await database.getCollection('name')).documents.size).toEqual(0);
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
    const cursor1 = await database.createCursor('name', 'population', { value: 3, id: false }, true); //with starting value + with traversing order (from low to high values)
    expect(cursor1).toBeDefined();
    expect(cursor1.isDoneTraversing()).toBe(false);
    let retrieveDocument = await cursor1.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('3'); // false < '3' => starting at '3'
    await cursor1.advanceCursor();
    retrieveDocument = await cursor1.retrieveDocument();
    assert(retrieveDocument);
    expect(database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('4');
    for (let i = 5; i <= 10; i++) await cursor1.advanceCursor();
    expect(await cursor1.retrieveDocument()).toBeUndefined();
    expect(cursor1.isDoneTraversing()).toBe(true);

    const cursor2 = await database.createCursor('name', 'population', { value: 10, id: false }, false); //with starting value + with traversing order (from high to low values)
    retrieveDocument = await cursor2.retrieveDocument();
    assert(retrieveDocument);
    expect(database.getFieldOfDocument(retrieveDocument, 'population').value).toEqual(9);

    const cursor3 = await database.createCursor('name', 'population', { value: 0, id: false }, true); //with starting value + with no traversing order (should have same behavior as cursor1)
    expect(cursor3).toBeDefined();
    expect(cursor3.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor3.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor3.advanceCursor();
    expect(cursor3.isDoneTraversing()).toBe(true);
    expect(await cursor3.retrieveDocument()).toBeUndefined();

    const cursor4 = await database.createCursor('name', 'population', undefined, true); //with no starting value + with traversing order (from low to high values)
    expect(cursor4).toBeDefined();
    expect(cursor4.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor4.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor4.advanceCursor();
    expect(cursor4.isDoneTraversing()).toBe(true);
    expect(await cursor4.retrieveDocument()).toBeUndefined();

    const cursor5 = await database.createCursor('name', 'population', undefined, false); //with no starting value + with traversing order (from high to low values)
    retrieveDocument = await cursor5.retrieveDocument();
    assert(retrieveDocument);
    expect(database.getFieldOfDocument(retrieveDocument, 'population').value).toEqual(9);

    const cursor6 = await database.createCursor('name', 'population', undefined, true); //with no starting value + with no traversing order (should have same behavior as cursor4)
    expect(cursor6).toBeDefined();
    expect(cursor6.isDoneTraversing()).toBe(false);
    retrieveDocument = await cursor6.retrieveDocument();
    expect(retrieveDocument).toBeDefined();
    assert(retrieveDocument);
    expect(database.getFieldOfDocument(retrieveDocument, 'id').value).toEqual('1');
    for (let i = 1; i <= 10; i++) await cursor6.advanceCursor();
    expect(cursor6.isDoneTraversing()).toBe(true);
    expect(await cursor6.retrieveDocument()).toBeUndefined();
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
    expect((await database.getCollection('name')).documents.size).toEqual(1);
    await database.deleteDocument(1, 'name');
    expect((await database.getCollection('name')).documents.size).toEqual(0);
  });
  test('commit', async () => {
    // how to test?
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
    expect((await database.getDocument(1, 'name')).size).toEqual(2);
    const fieldCity = { name: 'city', value: 'Tessenderlo' };
    await database.addField('name', 1, fieldCity);
    expect((await database.getDocument(1, 'name')).size).toEqual(3);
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
    expect((await database.getDocument(1, 'name')).size).toEqual(2);
    const fieldCity = { name: 'city', value: 'Tessenderlo' };
    await database.addField('name', 1, fieldCity);
    expect((await database.getDocument(1, 'name')).size).toEqual(3);
    await database.deleteField('name', 1, 'city');
    expect((await database.getDocument(1, 'name')).size).toEqual(2);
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
    expect((await database.getField('name', 1, 'population')).value).toEqual('thousand');
    await database.changeFieldValue('name', 1, 'population', 3980);
    expect((await database.getField('name', 1, 'population')).value).not.toEqual('thousand');
    expect((await database.getField('name', 1, 'population')).value).toEqual(3980);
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
    expect(database.getField('name', 1, 'inwonersaantal')).toBeDefined();
    await expect(database.getField('name', 1, 'population')).rejects.toThrowError();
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
    expect((await database.getCollection('name')).name).toEqual('name');
    expect((await database.getCollection('name')).documents.size).toEqual(1);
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
    expect((await database.getDocument(1, 'name')).size).toEqual(2);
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
    expect((await database.getField('name', 1, 'population')).value).toEqual('thousand');
    expect((await database.getCollection('name')).documents.size).toEqual(1);
  });
});
describe.each([Database])('Database: edge cases', () => {
  test('create document with duplicate id should fail', async () => {
    const dbFile = new MockFile();
    await dbFile.open();
    const database = await Database.open(dbFile);
    await database.createEmptyCollection('name');
    const fieldId1 = { name: 'id', value: 1 };
    const fieldId2 = { name: 'id', value: 2 }; // Duplicate field name 'id'
    let document = new Set<Field>() as Document;
    document = document.add(fieldId1).add(fieldId2);
    await expect(database.createDocument(document, 'name')).rejects.toThrow();
  });

  //Add A LOT of tests here to test edge cases
  //Should be added: documents with duplicate field names, handling large data, retrieving non-existing stuff,
  //adding fields that already exist, deleting non-existing stuff, renaming non-existing stuff,
  //perserving data after renaming, trying to add stuff to deleted stuff, ...
});
