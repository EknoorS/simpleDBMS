// @author Ward Van Nuffelen
// @date 2024-11-15

import { describe, expect, test } from 'vitest';
import { Database } from './simpledbms.mjs';
import { type Document, type Field } from './utils.mjs';
import { InMemoryBlockFileMock } from './freeblockfile.mjs';

// these tests are wrong bcs written in 5 minutes
describe.each([Database])('Database', () => {
  test.skip('works', async () => {
    const field1: Field = { key: 'id', value: 1, traversable: true };
    const field2: Field = { key: 'size', value: 3980, traversable: true };
    let document = new Set<Field>() as Document;
    document = document.add(field1).add(field2);
    const db = new Database(new InMemoryBlockFileMock());
    await db.createDocument(document, 'name');

    const d = db.getDatabase();
    expect(d).toHaveLength(1);

    const c = db.getCollection('name');
    expect(c).toBeDefined();
    expect(c.documents).toHaveLength(1);
    expect(c.documents).toContain(document);
    expect(c.name).toEqual('name');
    expect(db.getCollection('nonExistingCollection')).toBeUndefined();

    const doc = db.getDocument(1, 'name');
    expect(doc).toBeDefined();
    expect(doc).toContain(field1);
    expect(doc).toContain(field2);
    expect(db.getDocument(2, 'name')).toBeUndefined();

    const f = db.getField('name', 1, 'size');
    expect(f).toBeDefined();
    expect(f).toEqual(field2);
    expect(db.getField('name', 1, 'nonExistingField')).toBeUndefined();

    const fieldA: Field = { key: 'id', value: 2, traversable: true };
    const fieldB: Field = { key: 'id', value: '3', traversable: true };
    const fieldC: Field = { key: 'id', value: 1, traversable: false };
    let document2 = new Set<Field>() as Document;
    document2 = document2.add(fieldA).add(field2);
    let document3 = new Set<Field>() as Document;
    document3 = document3.add(fieldB).add(field2);
    let document4 = new Set<Field>() as Document;
    document4 = document4.add(fieldC).add(field2);

    await db.createDocument(document2, 'name');
    await db.createDocument(document3, 'name');
    expect(db.createDocument(document4, 'name')).toThrow();

    db.changeFieldValue('newName', 1, 'size', 5, true);
    expect(db.getField('newName', 1, 'size').value).toEqual(5);

    db.renameSingleField('name', 1, 'size', 'length');
    expect(db.getField('name', 1, 'length').value).toEqual(5);
    expect(db.getField('name', 2, 'length').value).toBeUndefined();

    db.renameAllFields('name', 'size', 'length');
    expect(db.getField('name', 2, 'length').value).toEqual(10);
    expect(db.getField('name', '3', 'length').value).toEqual(10);

    expect(db.createCursor('name', 'length', 0, true)).toBeDefined();

    db.deleteField('name', 2, 'length');
    expect(db.getField('name', 2, 'length').value).toBeUndefined();
    expect(db.deleteField('name', 2, 'id')).toThrow();

    db.addField('name', 2, field2, false);
    expect(db.getField('name', 2, 'length').value).toEqual(10);

    db.deleteDocument(2, 'name');
    expect(db.getCollection('name')).not.toContain(document2);

    db.renameCollection('name', 'newName');
    expect(db.getCollection('name')).toBeUndefined();
    expect(db.getCollection('newName')).toBeDefined();

    db.deleteCollection('newName');
    expect(db.getCollection('newName')).toBeUndefined();
    expect(db.getDatabase()).toHaveLength(0);

    db.commit();
    //rprex?
  });
});
