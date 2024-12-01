// @author Ward Van Nuffelen, Ilias Deschuyter
// @date 2024-11-16

import { describe, expect, test } from 'vitest';
import { Database, type Document, type Field } from './simpledbms.mjs';
//import { InMemoryBlockFileMock } from './freeblockfile.mjs';

describe.each([Database])('Database', () => {
  test('minimal requirements', async () => {
    const field1: Field = { name: 'id', value: 1 };
    const field2: Field = { name: 'size', value: 3980 };
    let document = new Set<Field>() as Document;
    document = document.add(field1).add(field2);
    const db = new Database();
    await db.createDocument(document, 'name');

    const d = await db.getDatabase();
    expect(d).toHaveLength(1);

    const c = await db.getCollection('name');
    expect(c).toBeDefined();
    expect(c.documents).toHaveLength(1);
    expect(c.documents).toContain(document);
    expect(c.name).toEqual('name');
    await expect(db.getCollection('nonExistingCollection')).rejects.toThrowError();

    const doc = await db.getDocument(1, 'name');
    expect(doc).toBeDefined();
    expect(doc).toContain(field1);
    expect(doc).toContain(field2);
    await expect(db.getDocument(2, 'name')).rejects.toThrowError();

    const f = await db.getField('name', 1, 'size');
    expect(f).toBeDefined();
    expect(f).toEqual(field2);
    await expect(db.getField('name', 1, 'nonExistingField')).rejects.toThrowError();

    const fieldA: Field = { name: 'id', value: 2 };
    const fieldB: Field = { name: 'id', value: '3' };
    const fieldC: Field = { name: 'id', value: 1 };
    let document2 = new Set<Field>() as Document;
    document2 = document2.add(fieldA).add(field2);
    let document3 = new Set<Field>() as Document;
    document3 = document3.add(fieldB).add(field2);
    let document4 = new Set<Field>() as Document;
    document4 = document4.add(fieldC).add(field2);

    await db.createDocument(document2, 'name');
    await db.createDocument(document3, 'name');
    await expect(db.createDocument(document4, 'name')).rejects.toThrowError(); // Field with id "1" already exists

    db.changeFieldValue('name', 1, 'size', 5);
    //const f1 = await db.getField('name', 1, 'size');
    //expect(f1.value).toEqual(5);

    //db.renameFields('name', 'size', 'length');
    const f2 = await db.getField('name', 2, 'size');
    const f3 = await db.getField('name', '3', 'size');
    expect(f2.value).toEqual(3980);
    expect(f3.value).toEqual(3980);

    //expect(db.createCursor('name', 'length', 0, true)).toBeDefined();

    //db.deleteField('name', 2, 'length');
    //const f9 = await db.getField('name', 2, 'size');
    //expect(f9.value).toBeUndefined();
    //expect(db.deleteField('name', 2, 'id')).toThrow();

    //await db.addField('name', 2, field2);
    //const f4 = await db.getField('name', 2, 'length');
    //expect(f4.value).toEqual(3980);

    await db.deleteDocument(2, 'name');
    const collection = await db.getCollection('name');
    expect(collection).not.toContain(document2);

    await db.renameCollection('name', 'newName');
    await expect(db.getCollection('name')).rejects.toThrowError();
    expect(await db.getCollection('newName')).toBeDefined();

    await db.deleteCollection('newName');
    await expect(db.getCollection('newName')).rejects.toThrowError();
    expect(await db.getDatabase()).toHaveLength(0);

    //db.commit();
  });
});
