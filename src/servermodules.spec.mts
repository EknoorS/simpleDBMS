// @author Mats Vanhamel
// @date 2024-11-25

import { it, expect, describe } from 'vitest';
import * as servermodules from './servermodules.mjs';
import { Database, type Collection, type Document, type Field, type Value } from './simpledbms.mjs';
import { MockFile } from './file.mjs';

// Helper functions
const createField = (name: string, value: Value): Field => ({ name, value });
const createDocument = (...fields: Field[]): Document => new Set(fields) as Document;
const setupDatabase = async () => {
  const dbFile = new MockFile();
  await dbFile.open();
  const database = await Database.open(dbFile);
  return { dbFile, database };
};

describe('test joining', () => {
  const personDoc1: Document = new Set([
    { name: 'id', value: 'Alice' },
    { name: 'pid', value: 1 },
    { name: 'age', value: 30 },
  ]);
  const personDoc2: Document = new Set([
    { name: 'id', value: 'Bob' },
    { name: 'pid', value: 2 },
    { name: 'age', value: 45 },
  ]);
  const personDoc3: Document = new Set([
    { name: 'id', value: 'Charlie' },
    { name: 'pid', value: 3 },
    { name: 'age', value: 50 },
  ]);
  const salaryDoc1: Document = new Set([
    { name: 'salary', value: 1000 },
    { name: 'id', value: 1 },
  ]);
  const salaryDoc2: Document = new Set([
    { name: 'salary', value: 500 },
    { name: 'id', value: 2 },
  ]);
  const salaryDoc3: Document = new Set([
    { name: 'salary', value: 2000 },
    { name: 'id', value: 4 },
  ]);
  const randomDoc: Document = new Set([
    { name: 'city', value: 'Paris' },
    { name: 'population', value: 100000 },
  ]);

  it('joining documents on same differently named field should combine fields', () => {
    const joinMap = new Map<string, string>();
    joinMap.set('id', 'pid');
    const joinedDoc = servermodules.joinDocumentsOn(personDoc1, salaryDoc1, joinMap);
    expect(
      documentsEqual(
        joinedDoc,
        new Set([
          { name: 'id', value: 'Alice' },
          { name: 'pid', value: 1 },
          { name: 'age', value: 30 },
          { name: 'salary', value: 1000 },
        ]),
      ),
    ).toBeTruthy();
  });

  it('joining documents on different differently named field should return empty', () => {
    const joinMap = new Map<string, string>();
    joinMap.set('id', 'pid');
    const joinedDoc = servermodules.joinDocumentsOn(personDoc1, salaryDoc2, joinMap);
    expect(joinedDoc).toHaveLength(0);
  });

  it('joining documents on no field should combine all fields', () => {
    const joinMap = new Map<string, string>();
    const joinedDoc = servermodules.joinDocumentsOn(personDoc1, randomDoc, joinMap);
    expect(
      documentsEqual(
        joinedDoc,
        new Set([
          { name: 'id', value: 'Alice' },
          { name: 'pid', value: 1 },
          { name: 'age', value: 30 },
          { name: 'city', value: 'Paris' },
          { name: 'population', value: 100000 },
        ]),
      ),
    ).toBeTruthy();
  });

  it('joining documents with other equally named fields present should rename one field', () => {
    const joinMap = new Map<string, string>();
    joinMap.set('id', 'pid');
    const joinedDoc = servermodules.joinDocumentsOn(
      personDoc1,
      createDocument(createField('age', 25), createField('id', 1)),
      joinMap,
    );
    expect(
      documentsEqual(
        joinedDoc,
        createDocument(
          createField('id', 'Alice'),
          createField('pid', 1),
          createField('age', 30),
          createField('age_2', 25),
        ),
      ),
    ).toBeTruthy();
  });

  // TO-DO: ADD ERROR TESTING
  // it('throw error when fieldnames non existent', () => {
  //   let joinMap = new Map<string, string>();
  //   joinMap.set('sid', 'nonExistentFieldName');
  //   expect(servermodules.joinDocumentsOn(salaryDoc1, personDoc1, joinMap)).toThrow();
  // })

  it('joining collections on traversables with unique values', async () => {
    const setup = await setupDatabase();
    const db = setup.database;

    await db.createEmptyCollection('people');
    await db.createDocument(personDoc1, 'people');
    await db.createDocument(personDoc2, 'people');
    await db.createDocument(personDoc3, 'people');

    await db.createEmptyCollection('salaries');
    await db.createDocument(salaryDoc1, 'salaries');
    await db.createDocument(salaryDoc2, 'salaries');
    await db.createDocument(salaryDoc3, 'salaries');

    const personJoinSalary = await servermodules.joinOnTraversables(db, 'people', 'salaries', 'pid', 'id');

    expect(
      collectionsEqual(personJoinSalary, {
        name: 'people join salaries',
        documents: new Set<Document>([
          new Set([
            { name: 'id', value: 'Alice' },
            { name: 'pid', value: 1 },
            { name: 'age', value: 30 },
            { name: 'salary', value: 1000 },
          ]),
          new Set([
            { name: 'id', value: 'Bob' },
            { name: 'pid', value: 2 },
            { name: 'age', value: 45 },
            { name: 'salary', value: 500 },
          ]),
        ]),
      }),
    ).toBeTruthy();
  });

  it('joining collections on traversables with consecutive equal values in both collections', async () => {
    const setup = await setupDatabase();
    const db = setup.database;

    await db.createEmptyCollection('coll1');
    await db.createEmptyCollection('coll2');

    await db.createDocument(createDocument(createField('id', 1), createField('val1', 2)), 'coll1');
    await db.createDocument(createDocument(createField('id', 2), createField('val1', 3)), 'coll1');
    await db.createDocument(createDocument(createField('id', 3), createField('val1', 3)), 'coll1');
    await db.createDocument(createDocument(createField('id', 4), createField('val1', 3)), 'coll1');
    await db.createDocument(createDocument(createField('id', 5), createField('val1', 4)), 'coll1');

    await db.createDocument(createDocument(createField('id', 1), createField('val2', 1)), 'coll2');
    await db.createDocument(createDocument(createField('id', 2), createField('val2', 2)), 'coll2');
    await db.createDocument(createDocument(createField('id', 3), createField('val2', 3)), 'coll2');
    await db.createDocument(createDocument(createField('id', 4), createField('val2', 3)), 'coll2');
    await db.createDocument(createDocument(createField('id', 5), createField('val2', 5)), 'coll2');

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([
        createDocument(createField('id', 1), createField('id_2', 2), createField('val1', 2)),
        createDocument(createField('id', 2), createField('id_2', 3), createField('val1', 3)),
        createDocument(createField('id', 2), createField('id_2', 4), createField('val1', 3)),
        createDocument(createField('id', 3), createField('id_2', 3), createField('val1', 3)),
        createDocument(createField('id', 3), createField('id_2', 4), createField('val1', 3)),
        createDocument(createField('id', 4), createField('id_2', 3), createField('val1', 3)),
        createDocument(createField('id', 4), createField('id_2', 4), createField('val1', 3)),
      ]),
    };

    const joinedCollection = await servermodules.joinOnTraversables(db, 'coll1', 'coll2', 'val1', 'val2');

    expect(collectionsEqual(joinedCollection, resultCollection)).toBeTruthy();
  });
  it('joining collections on traversables with consecutive equal values in one collection', async () => {
    const setup = await setupDatabase();
    const db = setup.database;

    await db.createEmptyCollection('coll1');
    await db.createEmptyCollection('coll2');

    await db.createDocument(createDocument(createField('id', 1), createField('val1', 2)), 'coll1');
    await db.createDocument(createDocument(createField('id', 2), createField('val1', 3)), 'coll1');
    await db.createDocument(createDocument(createField('id', 3), createField('val1', 3)), 'coll1');

    await db.createDocument(createDocument(createField('id', 1), createField('val2', 1)), 'coll2');
    await db.createDocument(createDocument(createField('id', 2), createField('val2', 3)), 'coll2');

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([
        createDocument(createField('id', 2), createField('id_2', 2), createField('val1', 3)),
        createDocument(createField('id', 3), createField('id_2', 2), createField('val1', 3)),
      ]),
    };

    const joinedCollection = await servermodules.joinOnTraversables(db, 'coll1', 'coll2', 'val1', 'val2');

    expect(collectionsEqual(joinedCollection, resultCollection)).toBeTruthy();
  });

  it('joining collections on traversables with consecutive equal values in the other collection', async () => {
    const setup = await setupDatabase();
    const db = setup.database;

    await db.createEmptyCollection('coll1');
    await db.createEmptyCollection('coll2');

    await db.createDocument(createDocument(createField('id', 1), createField('val2', 2)), 'coll2');
    await db.createDocument(createDocument(createField('id', 2), createField('val2', 3)), 'coll2');
    await db.createDocument(createDocument(createField('id', 3), createField('val2', 3)), 'coll2');

    await db.createDocument(createDocument(createField('id', 1), createField('val1', 1)), 'coll1');
    await db.createDocument(createDocument(createField('id', 2), createField('val1', 3)), 'coll1');

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([
        createDocument(createField('id', 2), createField('id_2', 2), createField('val1', 3)),
        createDocument(createField('id', 2), createField('id_2', 3), createField('val1', 3)),
      ]),
    };

    const joinedCollection = await servermodules.joinOnTraversables(db, 'coll1', 'coll2', 'val1', 'val2');

    expect(collectionsEqual(joinedCollection, resultCollection)).toBeTruthy();
  });
});

describe('test sorting', () => {
  it('sorting', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const doc1: Document = new Set([
      { name: 'id', value: 5 },
      { name: 'string', value: 'horse' },
      { name: 'bool', value: false },
    ]);
    const doc2: Document = new Set([
      { name: 'id', value: 3 },
      { name: 'string', value: 'dog' },
      { name: 'bool', value: true },
    ]);
    const doc3: Document = new Set([
      { name: 'id', value: 8 },
      { name: 'string', value: 'cat' },
      { name: 'bool', value: true },
    ]);
    await db.createEmptyCollection('sortCollection');
    await db.createDocument(doc1, 'sortCollection');
    await db.createDocument(doc2, 'sortCollection');
    await db.createDocument(doc3, 'sortCollection');

    const sort1: Array<Document> = await servermodules.sort(db, 'sortCollection', 'id', true);
    expect(sort1).toHaveLength(3);
    expect(documentsEqual(sort1.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sort1.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sort1.at(2) as Document, doc3)).toBeTruthy();

    const sort2: Array<Document> = await servermodules.sort(db, 'sortCollection', 'string', true);
    expect(sort2).toHaveLength(3);
    expect(documentsEqual(sort2.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sort2.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sort2.at(2) as Document, doc1)).toBeTruthy();

    const sort3: Array<Document> = await servermodules.sort(db, 'sortCollection', 'bool', true);
    expect(sort3).toHaveLength(3);
    expect(documentsEqual(sort3.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sort3.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sort3.at(2) as Document, doc3)).toBeTruthy();
  });
});

describe('test projecting', () => {
  const cityDoc1: Document = new Set([
    { name: 'id', value: 'Paris' },
    { name: 'Population', value: 1000000 },
    { name: 'Is_capital', value: true },
  ]);
  const cityDoc2: Document = new Set([
    { name: 'id', value: 'New-York' },
    { name: 'Population', value: 1234567 },
    { name: 'Is_capital', value: false },
    { name: 'Park', value: 'Central Park' },
  ]);
  const collection: Collection = { name: 'Cities', documents: new Set<Document>([cityDoc1, cityDoc2]) };

  it('project on fields defined for all documents', () => {
    const projectedCollection1: Collection = servermodules.project(collection, new Set<string>(['Population']));

    expect(projectedCollection1.name).toBe('Cities');
    expect(projectedCollection1.documents).toHaveLength(2);

    expect(
      collectionContainsDocument(projectedCollection1, new Set([{ name: 'Population', value: 1234567 }])),
    ).toBeTruthy();
    expect(
      collectionContainsDocument(projectedCollection1, new Set([{ name: 'Population', value: 1000000 }])),
    ).toBeTruthy();
  });

  it('project containing field not defined for all documents', () => {
    const projectedCollection2: Collection = servermodules.project(
      collection,
      new Set<string>(['id', 'Population', 'Park']),
    );

    expect(projectedCollection2.name).toBe('Cities');
    expect(projectedCollection2.documents).toHaveLength(2);

    expect(
      collectionContainsDocument(
        projectedCollection2,
        new Set([
          { name: 'id', value: 'Paris' },
          { name: 'Population', value: 1000000 },
        ]),
      ),
    ).toBeTruthy();
    expect(
      collectionContainsDocument(
        projectedCollection2,
        new Set([
          { name: 'id', value: 'New-York' },
          { name: 'Population', value: 1234567 },
          { name: 'Park', value: 'Central Park' },
        ]),
      ),
    ).toBeTruthy();
  });
});

describe('test helper functions', () => {
  const doc1 = new Set([
    { name: 'id', value: 'Paris' },
    { name: 'Population', value: 123456 },
    { name: 'Is_capital', value: true },
  ]);
  const doc2 = new Set([
    { name: 'id', value: 'Paris' }, // Not equal to doc1, different value
    { name: 'Population', value: 123456 },
    { name: 'Is_capital', value: false },
  ]);
  const doc3 = new Set([
    // Not equal to doc1, extra field
    { name: 'id', value: 'Paris' },
    { name: 'Population', value: 123456 },
    { name: 'Is_capital', value: true },
    { name: 'River', value: 'Seine' },
  ]);
  const doc4 = new Set([
    // Equal to doc1
    { name: 'Population', value: 123456 },
    { name: 'Is_capital', value: true },
    { name: 'id', value: 'Paris' },
  ]);

  const coll: Collection = { name: 'Cities', documents: new Set<Document>([doc1, doc2]) };

  it('fields equal', () => {
    expect(fieldsEqual({ name: 'size', value: 300 }, { value: 300, name: 'size' })).toBeTruthy();
    expect(fieldsEqual({ name: 'size', value: 300 }, { value: 290, name: 'size' })).toBeFalsy();
    expect(fieldsEqual({ name: 'size', value: 300 }, { value: 300, name: 'length' })).toBeFalsy();
  });

  it('documents equal', () => {
    expect(documentsEqual(doc1, doc2)).toBeFalsy();
    expect(documentsEqual(doc1, doc3)).toBeFalsy();
    expect(documentsEqual(doc1, doc4)).toBeTruthy();
  });

  it('collection contains document', () => {
    expect(collectionContainsDocument(coll, doc4)).toBeTruthy();
    expect(collectionContainsDocument(coll, doc3)).toBeFalsy();
  });

  it('collections equal', () => {
    expect(collectionsEqual(coll, servermodules.deepCloneCollection(coll))).toBeTruthy();
  });
});

function fieldsEqual(field1: Field, field2: Field): boolean {
  return field1.name === field2.name && field1.value === field2.value;
}

function documentsEqual(document1: Document, document2: Document): boolean {
  if (document1.size !== document2.size) {
    return false;
  }
  for (const field1 of document1) {
    let hasField: boolean = false;
    for (const field2 of document2) {
      if (fieldsEqual(field1, field2)) {
        hasField = true;
      }
    }
    if (!hasField) {
      return false;
    }
  }
  return true;
}

function collectionContainsDocument(collection: Collection, document: Document): boolean {
  for (const doc of collection.documents) {
    if (documentsEqual(doc, document)) {
      return true;
    }
  }
  return false;
}

function collectionsEqual(collection1: Collection, collection2: Collection): boolean {
  if (collection1.name !== collection2.name) {
    return false;
  }
  if (collection1.documents.size !== collection2.documents.size) {
    return false;
  }
  for (const doc of collection1.documents) {
    if (!collectionContainsDocument(collection2, doc)) {
      return false;
    }
  }
  return true;
}
