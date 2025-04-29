// @author Mats Vanhamel, Ward Van Nuffelen, Arnaud Vauterin
// @date 2025-2-28

import { it, expect, describe, beforeAll } from 'vitest';
import * as servermodules from './dataprocessing.mjs';
import { Database, type Collection, type Document, type Field, type Value } from '../simpledbms.mjs';
import { MockFile } from '../file.mjs';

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
const eqSetStrings = (xs: Set<string>, ys: Set<string>) => xs.size === ys.size && [...xs].every((x) => ys.has(x));

describe.sequential('test grouping traversable', () => {
  let db: Database;
  let transactionID: number | undefined;
  beforeAll(async () => {
    const setup = await setupDatabase();
    db = setup.database;
    transactionID = setup.transactionID;

    await db.createEmptyCollection('coll', transactionID);
    await db.createDocument(
      createDocument(createField('id', 1), createField('subject', 'math'), createField('score', 10)),
      'coll',
      transactionID,
    );
    await db.createDocument(
      createDocument(createField('id', 2), createField('subject', 'math'), createField('score', 5)),
      'coll',
      transactionID,
    );
    await db.createDocument(
      createDocument(createField('id', 3), createField('subject', 'math'), createField('score', 15)),
      'coll',
      transactionID,
    );
    await db.createDocument(
      createDocument(createField('id', 4), createField('subject', 'physics'), createField('score', 20)),
      'coll',
      transactionID,
    );
    await db.createDocument(
      createDocument(createField('id', 5), createField('subject', 'physics'), createField('score', 2)),
      'coll',
      transactionID,
    );

    await db.createDocument(
      createDocument(createField('id', 6), createField('subject', 'physics')),
      'coll',
      transactionID,
    );
    await db.createDocument(createDocument(createField('id', 7), createField('score', 2)), 'coll', transactionID);
  });

  it('grouping traversable', async () => {
    const maxGrouping = await servermodules.groupOnTraversable(db, 'coll', 'subject', 'score', 'MAX', transactionID);

    const minGrouping = await servermodules.groupOnTraversable(db, 'coll', 'subject', 'score', 'MIN', transactionID);

    const countGrouping = await servermodules.groupOnTraversable(
      db,
      'coll',
      'subject',
      'score',
      'COUNT',
      transactionID,
    );
    const sumGrouping = await servermodules.groupOnTraversable(db, 'coll', 'subject', 'score', 'SUM', transactionID);
    expect(
      documentsEqual(maxGrouping[0], createDocument(createField('id', 'math'), createField('MAX', 15))),
    ).toBeTruthy();
    expect(
      documentsEqual(maxGrouping[1], createDocument(createField('id', 'physics'), createField('MAX', 20))),
    ).toBeTruthy();
    expect(
      documentsEqual(minGrouping[0], createDocument(createField('id', 'math'), createField('MIN', 5))),
    ).toBeTruthy();
    expect(
      documentsEqual(minGrouping[1], createDocument(createField('id', 'physics'), createField('MIN', 2))),
    ).toBeTruthy();
    expect(
      documentsEqual(countGrouping[0], createDocument(createField('id', 'math'), createField('COUNT', 3))),
    ).toBeTruthy();
    expect(
      documentsEqual(countGrouping[1], createDocument(createField('id', 'physics'), createField('COUNT', 2))),
    ).toBeTruthy();
    expect(
      documentsEqual(sumGrouping[0], createDocument(createField('id', 'math'), createField('SUM', 30))),
    ).toBeTruthy();
    expect(
      documentsEqual(sumGrouping[1], createDocument(createField('id', 'physics'), createField('SUM', 22))),
    ).toBeTruthy();
  });
  it('grouping non-traversable', async () => {
    const maxGrouping = await servermodules.groupOnNonTraversable(db, 'coll', 'subject', 'score', 'MAX', transactionID);

    const minGrouping = await servermodules.groupOnNonTraversable(db, 'coll', 'subject', 'score', 'MIN', transactionID);

    const countGrouping = await servermodules.groupOnNonTraversable(
      db,
      'coll',
      'subject',
      'score',
      'COUNT',
      transactionID,
    );

    const sumGrouping = await servermodules.groupOnNonTraversable(db, 'coll', 'subject', 'score', 'SUM', transactionID);

    expect(
      maxGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'math'), createField('MAX', 15))),
      ),
    ).toBeTruthy();
    expect(
      maxGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'physics'), createField('MAX', 20))),
      ),
    ).toBeTruthy();
    expect(
      minGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'math'), createField('MIN', 5))),
      ),
    ).toBeTruthy();
    expect(
      minGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'physics'), createField('MIN', 2))),
      ),
    ).toBeTruthy();
    expect(
      sumGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'math'), createField('SUM', 30))),
      ),
    ).toBeTruthy();
    expect(
      sumGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'physics'), createField('SUM', 22))),
      ),
    ).toBeTruthy();
    expect(
      countGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'math'), createField('COUNT', 3))),
      ),
    ).toBeTruthy();
    expect(
      countGrouping.some((doc: Document) =>
        documentsEqual(doc, createDocument(createField('id', 'physics'), createField('COUNT', 2))),
      ),
    ).toBeTruthy();
  });
});

describe('test joining', () => {
  const personDoc1: Document = createDocument(
    createField('id', 'Alice'),
    createField('pid', 1),
    createField('age', 30),
  );
  const personDoc2: Document = createDocument(createField('id', 'Bob'), createField('pid', 2), createField('age', 45));
  const personDoc3: Document = createDocument(
    createField('id', 'Charlie'),
    createField('pid', 3),
    createField('age', 50),
  );
  const salaryDoc1: Document = createDocument(createField('id', 1), createField('salary', 1000));
  const salaryDoc2: Document = createDocument(createField('id', 2), createField('salary', 500));
  const salaryDoc3: Document = createDocument(createField('id', 4), createField('salary', 2000));
  const randomDoc: Document = createDocument(createField('id', 'Paris'), createField('population', 100000));

  it('joining documents on same differently named field should combine fields', () => {
    const joinMap = new Map<string, string>();
    joinMap.set('id', 'pid');
    const joinedDoc = servermodules.joinDocumentsOn(personDoc1, salaryDoc1, 'people', 'salaries', joinMap);
    expect(
      documentsEqual(
        joinedDoc,
        createDocument(
          createField('pid/id', 1),
          createField('id', 'Alice'),
          createField('age', 30),
          createField('salary', 1000),
        ),
      ),
    ).toBeTruthy();
  });

  it('joining documents on non-id fields concatenates ids', () => {
    const doc1: Document = createDocument(createField('id', 100), createField('sid', 1));
    const doc2: Document = createDocument(createField('id', 'string'), createField('sid', 1));
    const doc3: Document = createDocument(createField('id', true), createField('sid', 1));

    const joinMap = new Map<string, string>();
    joinMap.set('sid', 'sid');

    const joinedDoc1 = servermodules.joinDocumentsOn(doc1, doc2, 'coll1', 'coll2', joinMap);
    const joinedDoc2 = servermodules.joinDocumentsOn(doc2, doc3, 'coll2', 'coll3', joinMap);
    const joinedDoc3 = servermodules.joinDocumentsOn(doc1, doc3, 'coll1', 'coll3', joinMap);

    expect(
      documentsEqual(joinedDoc1, createDocument(createField('id', '100 - string'), createField('sid', 1))),
    ).toBeTruthy();

    expect(
      documentsEqual(joinedDoc2, createDocument(createField('id', 'string - true'), createField('sid', 1))),
    ).toBeTruthy();

    expect(
      documentsEqual(joinedDoc3, createDocument(createField('id', '100 - true'), createField('sid', 1))),
    ).toBeTruthy();
  });

  it('joining documents on different differently named field should return empty', () => {
    const joinMap = new Map<string, string>();
    joinMap.set('id', 'pid');
    const joinedDoc = servermodules.joinDocumentsOn(personDoc1, salaryDoc2, 'people', 'salaries', joinMap);
    expect(joinedDoc).toHaveLength(0);
  });

  it('joining documents on no field should combine all fields', () => {
    const joinMap = new Map<string, string>();
    const joinedDoc = servermodules.joinDocumentsOn(personDoc1, randomDoc, 'people', 'random', joinMap);
    expect(
      documentsEqual(
        joinedDoc,
        createDocument(
          createField('id', 'Alice - Paris'),
          createField('pid', 1),
          createField('age', 30),
          createField('population', 100000),
        ),
      ),
    ).toBeTruthy();
  });

  it('joining documents with other equally named fields present should rename both fields', () => {
    const joinMap = new Map<string, string>();
    joinMap.set('id', 'pid');
    const joinedDoc1 = servermodules.joinDocumentsOn(
      personDoc1,
      createDocument(createField('age', 25), createField('id', 1)),
      'people',
      'ages',
      joinMap,
    );
    expect(
      documentsEqual(
        joinedDoc1,
        createDocument(
          createField('id', 'Alice'),
          createField('pid/id', 1),
          createField('people-age', 30),
          createField('ages-age', 25),
        ),
      ),
    ).toBeTruthy();
  });

  it('joining documents naming edge cases', () => {
    const doc1 = createDocument(
      createField('id', 1),
      createField('val1', 1),
      createField('val1/val2', 10),
      createField('sharedField', 9),
    );
    const doc2 = createDocument(
      createField('id', 2),
      createField('val2', 1),
      createField('sharedField', 10),
      createField('coll2-sharedField', 20),
      createField('coll1-sharedField_2', 11),
    );

    const joinedDoc2 = servermodules.joinDocumentsOn(
      doc1,
      doc2,
      'coll1',
      'coll2',
      new Map<string, string>([['val2', 'val1']]),
    );

    expect(
      documentsEqual(
        joinedDoc2,
        createDocument(
          createField('id', '1 - 2'),
          createField('val1/val2', 1),
          createField('coll1-val1/val2', 10),
          createField('coll1-sharedField_2', 9),
          createField('coll2-sharedField_2', 10),
          createField('coll2-sharedField', 20),
          createField('coll2-coll1-sharedField_2', 11),
        ),
      ),
    ).toBeTruthy();
  });

  it('getting join collection names', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('coll1', transactionID);
    await db.createEmptyCollection('coll2', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('val1', 2)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val3', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('coll1-val3', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 5)), 'coll1', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('val2', 1)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val2', 2)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val3', 3)), 'coll2', transactionID);

    const result = await servermodules.getJoinFieldNames(
      db,
      'coll1',
      'coll2',
      new Map<string, string>([['val2', 'val1']]),
      transactionID,
    );
    const expected = new Set<string>(['id', 'val1/val2', 'coll1-val3', 'coll2-val3', 'coll1-coll1-val3']);
    expect(eqSetStrings(expected, result)).toBeTruthy();
  });

  it('getting join collection names edge cases', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('coll1', transactionID);
    await db.createEmptyCollection('coll2', transactionID);

    await db.createDocument(
      createDocument(
        createField('id', 1),
        createField('val1', 1),
        createField('val1/val2', 10),
        createField('sharedField', 9),
      ),
      'coll1',
      transactionID,
    );
    await db.createDocument(
      createDocument(
        createField('id', 2),
        createField('val2', 1),
        createField('sharedField', 10),
        createField('coll2-sharedField', 20),
        createField('coll1-sharedField_2', 11),
      ),
      'coll2',
      transactionID,
    );

    const result = await servermodules.getJoinFieldNames(
      db,
      'coll1',
      'coll2',
      new Map<string, string>([['val2', 'val1']]),
      transactionID,
    );
    const expected = new Set<string>([
      'id',
      'val1/val2',
      'coll1-val1/val2',
      'coll1-sharedField_2',
      'coll2-sharedField_2',
      'coll2-sharedField',
      'coll2-coll1-sharedField_2',
    ]);
    expect(eqSetStrings(expected, result)).toBeTruthy();

    await db.createEmptyCollection('coll3', transactionID);
    await db.createEmptyCollection('coll4', transactionID);
    await db.createDocument(createDocument(createField('id', 1)), 'coll3', transactionID);
    await db.createDocument(createDocument(createField('id', 1)), 'coll4', transactionID);
    expect(
      eqSetStrings(
        new Set<string>(['id']),
        await servermodules.getJoinFieldNames(
          db,
          'coll3',
          'coll4',
          new Map<string, string>([['id', 'id']]),
          transactionID,
        ),
      ),
    ).toBeTruthy();
  });

  it('empty return when fieldnames non existent', () => {
    const joinMap1 = new Map<string, string>();
    joinMap1.set('pid', 'nonExistentFieldName');
    expect(() => {
      servermodules.joinDocumentsOn(salaryDoc1, personDoc1, 'salaries', 'people', joinMap1);
    }).toHaveLength(0);

    const joinMap2 = new Map<string, string>();
    joinMap2.set('nonExistentFieldName', 'id');
    expect(() => {
      servermodules.joinDocumentsOn(salaryDoc1, personDoc1, 'salaries', 'people', joinMap2);
    }).toHaveLength(0);
  });

  it('joining collections on traversables with unique values', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('people', transactionID);
    await db.createDocument(personDoc1, 'people', transactionID);
    await db.createDocument(personDoc2, 'people', transactionID);
    await db.createDocument(personDoc3, 'people', transactionID);

    await db.createEmptyCollection('salaries', transactionID);
    await db.createDocument(salaryDoc1, 'salaries', transactionID);
    await db.createDocument(salaryDoc2, 'salaries', transactionID);
    await db.createDocument(salaryDoc3, 'salaries', transactionID);

    const personJoinSalary1 = await servermodules.joinOnTraversables(
      db,
      'people',
      'salaries',
      'pid',
      'id',
      new Map<string, string>(),
      transactionID,
    );

    const personJoinSalary2 = await servermodules.joinOnTraversables(
      db,
      'salaries',
      'people',
      'id',
      'pid',
      new Map<string, string>(),
      transactionID,
    );

    expect(
      collectionsEqual(personJoinSalary1, {
        name: 'people join salaries',
        documents: new Set<Document>([
          createDocument(
            createField('id', 'Alice'),
            createField('pid/id', 1),
            createField('age', 30),
            createField('salary', 1000),
          ),

          createDocument(
            createField('id', 'Bob'),
            createField('pid/id', 2),
            createField('age', 45),
            createField('salary', 500),
          ),
        ]),
      }),
    ).toBeTruthy();

    expect(
      collectionsEqual(personJoinSalary2, {
        name: 'salaries join people',
        documents: new Set<Document>([
          createDocument(
            createField('id/pid', 1),
            createField('id', 'Alice'),
            createField('age', 30),
            createField('salary', 1000),
          ),

          createDocument(
            createField('id/pid', 2),
            createField('id', 'Bob'),
            createField('age', 45),
            createField('salary', 500),
          ),
        ]),
      }),
    ).toBeTruthy();
  });

  it('joining collections on traversables with consecutive equal values in both collections', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('coll1', transactionID);
    await db.createEmptyCollection('coll2', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('val1', 2)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 5), createField('val1', 4)), 'coll1', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('val2', 1)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val2', 2)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 5), createField('val2', 5)), 'coll2', transactionID);

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([
        createDocument(createField('id', '1 - 2'), createField('val1/val2', 2)),
        createDocument(createField('id', '2 - 3'), createField('val1/val2', 3)),
        createDocument(createField('id', '2 - 4'), createField('val1/val2', 3)),
        createDocument(createField('id', '3 - 3'), createField('val1/val2', 3)),
        createDocument(createField('id', '3 - 4'), createField('val1/val2', 3)),
        createDocument(createField('id', '4 - 3'), createField('val1/val2', 3)),
        createDocument(createField('id', '4 - 4'), createField('val1/val2', 3)),
      ]),
    };

    const joinedCollection = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'val1',
      'val2',
      new Map<string, string>(),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection, resultCollection)).toBeTruthy();
  });
  it('joining collections on traversables with consecutive equal values in one collection', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('coll1', transactionID);
    await db.createEmptyCollection('coll2', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('val1', 2)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('val1', 3)), 'coll1', transactionID);

    // Collection2 has less Documents
    await db.createDocument(createDocument(createField('id', 1), createField('val2', 1)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val2', 5)), 'coll2', transactionID);

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([
        createDocument(createField('id', '2 - 2'), createField('val1/val2', 3)),
        createDocument(createField('id', '3 - 2'), createField('val1/val2', 3)),
        createDocument(createField('id', '4 - 2'), createField('val1/val2', 3)),
      ]),
    };

    const joinedCollection1 = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'val1',
      'val2',
      new Map<string, string>(),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection1, resultCollection)).toBeTruthy();

    // Collection2 has equal amount of Documents
    await db.createDocument(createDocument(createField('id', 4), createField('val2', 6)), 'coll2', transactionID);

    const joinedCollection2 = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'val1',
      'val2',
      new Map<string, string>(),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection2, resultCollection)).toBeTruthy();

    // Collection2 has more Documents
    await db.createDocument(createDocument(createField('id', 5), createField('val2', 6)), 'coll2', transactionID);

    const joinedCollection3 = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'val1',
      'val2',
      new Map<string, string>(),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection3, resultCollection)).toBeTruthy();
  });

  it('joining collections on traversables with consecutive equal values in the other collection', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('coll1', transactionID);
    await db.createEmptyCollection('coll2', transactionID);

    // Collection1 has less Documents
    await db.createDocument(createDocument(createField('id', 1), createField('val1', 1)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val1', 5)), 'coll1', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('val2', 2)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('val2', 3)), 'coll2', transactionID);

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([
        createDocument(createField('id', '2 - 2'), createField('val1/val2', 3)),
        createDocument(createField('id', '2 - 3'), createField('val1/val2', 3)),
        createDocument(createField('id', '2 - 4'), createField('val1/val2', 3)),
      ]),
    };

    const joinedCollection1 = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'val1',
      'val2',
      new Map<string, string>(),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection1, resultCollection)).toBeTruthy();

    // Collection1 has equal amount of Documents
    await db.createDocument(createDocument(createField('id', 4), createField('val1', 6)), 'coll1', transactionID);

    const joinedCollection2 = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'val1',
      'val2',
      new Map<string, string>(),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection2, resultCollection)).toBeTruthy();

    // Collection1 has more Documents
    await db.createDocument(createDocument(createField('id', 5), createField('val1', 6)), 'coll1', transactionID);

    const joinedCollection3 = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'val1',
      'val2',
      new Map<string, string>(),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection3, resultCollection)).toBeTruthy();
  });

  it('joining collections on multiple fields with one traversable', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('coll1', transactionID);
    await db.createEmptyCollection('coll2', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('_val1', 1)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('_val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('_val1', 3)), 'coll1', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('_val2', 2)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('_val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('_val2', 3)), 'coll2', transactionID);

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([createDocument(createField('id', 2), createField('_val1/_val2', 3))]),
    };

    const joinedCollection = await servermodules.joinOnTraversables(
      db,
      'coll1',
      'coll2',
      'id',
      'id',
      new Map<string, string>([['_val2', '_val1']]),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection, resultCollection)).toBeTruthy();
  });

  it('joining collections on non-traversables', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('coll1', transactionID);
    await db.createEmptyCollection('coll2', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('_val1', 2)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('_val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('_val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('_val1', 3)), 'coll1', transactionID);
    await db.createDocument(createDocument(createField('id', 5), createField('_val1', 4)), 'coll1', transactionID);

    await db.createDocument(createDocument(createField('id', 1), createField('_val2', 1)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 2), createField('_val2', 2)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('_val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 4), createField('_val2', 3)), 'coll2', transactionID);
    await db.createDocument(createDocument(createField('id', 5), createField('_val2', 5)), 'coll2', transactionID);

    const resultCollection = {
      name: 'coll1 join coll2',
      documents: new Set<Document>([
        createDocument(createField('id', '1 - 2'), createField('_val1/_val2', 2)),
        createDocument(createField('id', '2 - 3'), createField('_val1/_val2', 3)),
        createDocument(createField('id', '2 - 4'), createField('_val1/_val2', 3)),
        createDocument(createField('id', '3 - 3'), createField('_val1/_val2', 3)),
        createDocument(createField('id', '3 - 4'), createField('_val1/_val2', 3)),
        createDocument(createField('id', '4 - 3'), createField('_val1/_val2', 3)),
        createDocument(createField('id', '4 - 4'), createField('_val1/_val2', 3)),
      ]),
    };

    const joinedCollection = await servermodules.joinOnNonTraversables(
      db,
      'coll1',
      'coll2',
      new Map<string, string>([['_val2', '_val1']]),
      transactionID,
    );

    expect(collectionsEqual(joinedCollection, resultCollection)).toBeTruthy();
  });

  it('error when given non-existent collection', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    void expect(
      servermodules.joinOnNonTraversables(
        db,
        'non-existent-collection1',
        'non-existent-collection2',
        new Map<string, string>([['field1', 'field2']]),
        transactionID,
      ),
    ).rejects.toThrow();

    void expect(
      servermodules.joinOnTraversables(
        db,
        'non-existent-collection1',
        'non-existent-collection2',
        'field1',
        'field2',
        new Map<string, string>(),
        transactionID,
      ),
    ).rejects.toThrow();
  });

  it('error when given field not in collection for traversable join', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('a', transactionID);
    await db.createEmptyCollection('b', transactionID);

    void expect(
      servermodules.joinOnTraversables(db, 'a', 'b', 'field1', 'field2', new Map<string, string>(), transactionID),
    ).rejects.toThrow();
  });
  it('return empty when given field not in collection for non-traversable join', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('a', transactionID);
    await db.createEmptyCollection('b', transactionID);

    const joinedCollection = await servermodules.joinOnNonTraversables(
      db,
      'a',
      'b',
      new Map<string, string>([['field1', 'field2']]),
      transactionID,
    );

    expect(joinedCollection.name).toBe('a join b');
    expect(joinedCollection.documents).toHaveLength(0);
  });
  it('calculating a page of a join', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('a', transactionID);
    await db.createDocument(createDocument(createField('id', 'a'), createField('field', 1)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 3)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'e'), createField('field', 5)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 6)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 7)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 8)), 'a', transactionID);

    await db.createEmptyCollection('b', transactionID);
    await db.createDocument(createDocument(createField('id', 'a'), createField('field', 1)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'e'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 3)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 4)), 'b', transactionID);

    const result = await servermodules.joinOnTraversablesPaginated(
      db,
      'a',
      'b',
      'field',
      'field',
      false,
      false,
      false,
      false,
      10,
      true,
      true,
      new Map<string, string>(),
      transactionID,
    );

    const docs = [
      createDocument(createField('id1', 'a'), createField('id2', 'a'), createField('field_', 1)),
      createDocument(createField('id1', 'b'), createField('id2', 'b'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'c'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'd'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'e'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'f'), createField('field_', 2)),
      createDocument(createField('id1', 'c'), createField('id2', 'b'), createField('field_', 2)),
      createDocument(createField('id1', 'c'), createField('id2', 'c'), createField('field_', 2)),
      createDocument(createField('id1', 'c'), createField('id2', 'd'), createField('field_', 2)),
      createDocument(createField('id1', 'c'), createField('id2', 'e'), createField('field_', 2)),
    ];
    expect(result).toHaveLength(docs.length);
    for (let i = 0; i++; i < result.length) {
      expect(documentsEqual(result[i], docs[i]));
    }
  });
  it('calculating a page of a join downwards', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('a', transactionID);
    await db.createDocument(createDocument(createField('id', 'a'), createField('field', 1)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 3)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'e'), createField('field', 5)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 6)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 7)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 8)), 'a', transactionID);

    await db.createEmptyCollection('b', transactionID);
    await db.createDocument(createDocument(createField('id', 'a'), createField('field', 1)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'e'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 3)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 4)), 'b', transactionID);

    const result = await servermodules.joinOnTraversablesPaginated(
      db,
      'a',
      'b',
      'field',
      'field',
      'c',
      2,
      'd',
      2,
      10,
      false,
      false,
      new Map<string, string>(),
      transactionID,
    );

    const docs = [
      createDocument(createField('id1', 'c'), createField('id2', 'c'), createField('field_', 2)),
      createDocument(createField('id1', 'c'), createField('id2', 'b'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'f'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'e'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'd'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'c'), createField('field_', 2)),
      createDocument(createField('id1', 'b'), createField('id2', 'b'), createField('field_', 2)),
      createDocument(createField('id1', 'a'), createField('id2', 'a'), createField('field_', 1)),
    ];
    expect(result).toHaveLength(docs.length);
    for (let i = 0; i++; i < result.length) {
      expect(documentsEqual(result[i], docs[i]));
    }
  });
  it('calculating a page of a join when joining on an id 1', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('a', transactionID);
    await db.createDocument(createDocument(createField('id', 'a'), createField('field', 1)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 3)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'e'), createField('field', 5)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 6)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 7)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 8)), 'a', transactionID);

    await db.createEmptyCollection('b', transactionID);
    await db.createDocument(createDocument(createField('id', 1), createField('field', 1)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'e'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 3)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 4)), 'b', transactionID);

    const result = await servermodules.joinOnTraversablesPaginated(
      db,
      'a',
      'b',
      'field',
      'id',
      false,
      false,
      false,
      false,
      1,
      true,
      true,
      new Map<string, string>(),
      transactionID,
    );

    expect(result).toHaveLength(1);
    expect(
      documentsEqual(
        result[0],
        createDocument(createField('id1', 'a'), createField('id2', 1), createField('field2', 1)),
      ),
    ).toBeTruthy();
  });
  it('calculating a page of a join of an empty collection', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('a', transactionID);
    await db.createDocument(createDocument(createField('id', 'a'), createField('field', 1)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 3)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 3), createField('field', 5)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 6)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 7)), 'a', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 8)), 'a', transactionID);

    await db.createEmptyCollection('b', transactionID);
    await db.createDocument(createDocument(createField('id', 1), createField('field', 1)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'b'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'c'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'd'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'e'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'f'), createField('field', 2)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'g'), createField('field', 3)), 'b', transactionID);
    await db.createDocument(createDocument(createField('id', 'h'), createField('field', 4)), 'b', transactionID);

    const result = await servermodules.joinOnTraversablesPaginated(
      db,
      'a',
      'b',
      'id',
      'field',
      false,
      false,
      false,
      false,
      1,
      true,
      true,
      new Map<string, string>(),
      transactionID,
    );

    expect(result).toHaveLength(1);
    expect(
      documentsEqual(
        result[0],
        createDocument(createField('id1', 3), createField('id2', 'g'), createField('field1', 5)),
      ),
    ).toBeTruthy();
  });
  it('calculating a page of a join when joining on an id 2', async () => {
    const setup = await setupDatabase();
    const db = setup.database;
    const transactionID = setup.transactionID;

    await db.createEmptyCollection('a', transactionID);
    await db.createEmptyCollection('b', transactionID);

    const result = await servermodules.joinOnTraversablesPaginated(
      db,
      'a',
      'b',
      'id',
      'field',
      false,
      false,
      false,
      false,
      1,
      true,
      true,
      new Map<string, string>(),
      transactionID,
    );

    expect(result).toEqual([]);
  });
});

describe('test sorting', async () => {
  const setup = await setupDatabase();
  const db = setup.database;
  const transactionID = setup.transactionID;

  const doc1: Document = createDocument(
    createField('id', 5),
    createField('string', 'horse'),
    createField('bool', false),
    createField('mixed', 8),
    createField('unique', 1),
  );

  const doc2: Document = createDocument(
    createField('id', 3),
    createField('string', 'dog'),
    createField('bool', true),
    createField('mixed', 'string'),
  );

  const doc3: Document = createDocument(
    createField('id', 8),
    createField('string', 'cat'),
    createField('bool', true),
    createField('mixed', false),
  );

  await db.createEmptyCollection('sortCollection', transactionID);
  await db.createDocument(doc1, 'sortCollection', transactionID);
  await db.createDocument(doc2, 'sortCollection', transactionID);
  await db.createDocument(doc3, 'sortCollection', transactionID);

  it('sorting on int as traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'id',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc3)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'id',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc2)).toBeTruthy();
  });

  it('sorting on int as non-traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'id',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc3)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'id',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc2)).toBeTruthy();
  });

  it('sorting on string as traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'string',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc1)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'string',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc3)).toBeTruthy();
  });

  it('sorting on string as non-traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'string',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc1)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'string',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc3)).toBeTruthy();
  });
  it('sorting on bool as traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'bool',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc3)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'bool',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc1)).toBeTruthy();
  });

  it('sorting on bool as non-traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'bool',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc3)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'bool',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc1)).toBeTruthy();
  });

  it('sorting on mixed types as traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'mixed',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc2)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'mixed',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc3)).toBeTruthy();
  });

  it('sorting on mixed types as non-traversable', async () => {
    const sortAscend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'mixed',
      true,
      transactionID,
    );
    expect(sortAscend).toHaveLength(3);
    expect(documentsEqual(sortAscend.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortAscend.at(2) as Document, doc2)).toBeTruthy();

    const sortDescend: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'mixed',
      false,
      transactionID,
    );
    expect(sortDescend).toHaveLength(3);
    expect(documentsEqual(sortDescend.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(sortDescend.at(2) as Document, doc3)).toBeTruthy();
  });

  it('sorting on field which is not in documents does not return these documents', async () => {
    const sortTraversable: Array<Document> = await servermodules.sortTraversable(
      db,
      'sortCollection',
      'unique',
      true,
      transactionID,
    );
    expect(sortTraversable).toHaveLength(1);
    expect(documentsEqual(sortTraversable.at(0) as Document, doc1)).toBeTruthy();

    const sortNonTraversable: Array<Document> = await servermodules.sortNonTraversable(
      db,
      'sortCollection',
      'unique',
      true,
      transactionID,
    );
    expect(sortNonTraversable).toHaveLength(1);
    expect(documentsEqual(sortNonTraversable.at(0) as Document, doc1)).toBeTruthy();
  });

  it('paginated sorting on number ascending', async () => {
    const paginatedSorted: Array<Document> = await servermodules.sortTraversablePaginated(
      db,
      'sortCollection',
      'id',
      true,
      3,
      3,
      1,
      true,
      transactionID,
    );
    expect(paginatedSorted).toHaveLength(1);
    expect(documentsEqual(paginatedSorted.at(0) as Document, doc2)).toBeTruthy();
  });

  it('paginated sorting on string descending', async () => {
    const paginatedSorted: Array<Document> = await servermodules.sortTraversablePaginated(
      db,
      'sortCollection',
      'string',
      false,
      'dog',
      3,
      2,
      true,
      transactionID,
    );
    expect(paginatedSorted).toHaveLength(2);
    expect(documentsEqual(paginatedSorted.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(paginatedSorted.at(1) as Document, doc3)).toBeTruthy();
  });

  it('paginated sorting on bool', async () => {
    const paginatedSorted: Array<Document> = await servermodules.sortTraversablePaginated(
      db,
      'sortCollection',
      'bool',
      false,
      false,
      8,
      1000,
      true,
      transactionID,
    );
    expect(paginatedSorted).toHaveLength(1);
    expect(documentsEqual(paginatedSorted.at(0) as Document, doc1)).toBeTruthy();
  });

  it('paginated sorting throws error', async () => {
    void (await expect(
      servermodules.sortTraversablePaginated(db, 'sortCollection', 'id', true, 3, 3, 0, true, transactionID),
    ).rejects.toThrow());
  });
});

describe('test projecting', () => {
  const cityDoc1: Document = createDocument(
    createField('id', 'Paris'),
    createField('Population', 1000000),
    createField('Is_capital', true),
  );

  const cityDoc2: Document = createDocument(
    createField('id', 'New-York'),
    createField('Population', 1234567),
    createField('Is_capital', false),
    createField('Park', 'Central Park'),
  );

  const collection: Collection = { name: 'Cities', documents: new Set<Document>([cityDoc1, cityDoc2]) };

  it('project on fields defined for all documents', () => {
    const projectedCollection1: Collection = servermodules.project(collection, new Set<string>(['Population']));

    expect(projectedCollection1.name).toBe('Cities');
    expect(projectedCollection1.documents).toHaveLength(2);

    expect(
      collectionContainsDocument(projectedCollection1, createDocument(createField('Population', 1234567))),
    ).toBeTruthy();
    expect(
      collectionContainsDocument(projectedCollection1, createDocument(createField('Population', 1000000))),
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
        createDocument(createField('id', 'Paris'), createField('Population', 1000000)),
      ),
    ).toBeTruthy();

    expect(
      collectionContainsDocument(
        projectedCollection2,
        createDocument(
          createField('id', 'New-York'),
          createField('Population', 1234567),
          createField('Park', 'Central Park'),
        ),
      ),
    ).toBeTruthy();
  });

  it('project on field which no document has returns empty documents', () => {
    const projectedCollection: Collection = servermodules.project(collection, new Set<string>(['non-existent-field']));
    expect(
      collectionsEqual(projectedCollection, {
        name: 'Cities',
        documents: new Set<Document>([createDocument(), createDocument()]),
      }),
    ).toBeTruthy();
  });
});

describe('test filtering', async () => {
  const setup = await setupDatabase();
  const db = setup.database;
  const transactionID = setup.transactionID;

  const doc1: Document = createDocument(
    createField('id', 5),
    createField('string', 'horse'),
    createField('bool', false),
    createField('mixed', 8),
    createField('unique', 1),
  );

  const doc2: Document = createDocument(
    createField('id', 3),
    createField('string', 'dog'),
    createField('bool', true),
    createField('mixed', 'string'),
  );

  const doc3: Document = createDocument(
    createField('id', 8),
    createField('string', 'cat'),
    createField('bool', true),
    createField('mixed', false),
  );

  const docA: Document = createDocument(createField('id', 'a'), createField('field', 'a'));

  const docB: Document = createDocument(createField('id', 'b'), createField('field', 'b'));

  const docC: Document = createDocument(createField('id', 'c'), createField('field', 'c'));

  const docD: Document = createDocument(createField('id', 'd'), createField('field', 'd'));

  const docE: Document = createDocument(createField('id', 'e'), createField('field', 'e'));

  const docF: Document = createDocument(createField('id', 'f'), createField('field', 'f'));

  await db.createEmptyCollection('filterCollection', transactionID);
  await db.createDocument(doc1, 'filterCollection', transactionID);
  await db.createDocument(doc2, 'filterCollection', transactionID);
  await db.createDocument(doc3, 'filterCollection', transactionID);

  await db.createEmptyCollection('filterPageCollection', transactionID);
  await db.createDocument(docA, 'filterPageCollection', transactionID);
  await db.createDocument(docB, 'filterPageCollection', transactionID);
  await db.createDocument(docC, 'filterPageCollection', transactionID);
  await db.createDocument(docD, 'filterPageCollection', transactionID);
  await db.createDocument(docE, 'filterPageCollection', transactionID);
  await db.createDocument(docF, 'filterPageCollection', transactionID);

  it('filter on int as traversable', async () => {
    const filtered: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'id',
      4,
      9,
      transactionID,
    );
    expect(filtered).toHaveLength(2);
    expect(documentsEqual(filtered.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc3)).toBeTruthy();
  });
  it('filter on int as non-traversable', async () => {
    const filtered: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'id',
      4,
      9,
      transactionID,
    );
    expect(filtered).toHaveLength(2);
    expect(documentsEqual(filtered.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc3)).toBeTruthy();
  });
  it('filter on string as traversable', async () => {
    const filtered: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'string',
      'a',
      'e',
      transactionID,
    );
    expect(filtered).toHaveLength(2);
    expect(documentsEqual(filtered.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc2)).toBeTruthy();
  });
  it('filter on string as non-traversable', async () => {
    const filtered: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'string',
      'a',
      'e',
      transactionID,
    );
    expect(filtered).toHaveLength(2);
    expect(documentsEqual(filtered.at(0) as Document, doc3)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc2)).toBeTruthy();
  });
  it('filter on bool as traversable', async () => {
    const filtered: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'bool',
      true,
      true,
      transactionID,
    );
    expect(filtered).toHaveLength(2);
    expect(documentsEqual(filtered.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc3)).toBeTruthy();
  });
  it('filter on bool as non-traversable', async () => {
    const filtered: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'bool',
      true,
      true,
      transactionID,
    );
    expect(filtered).toHaveLength(2);
    expect(documentsEqual(filtered.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc3)).toBeTruthy();
  });
  it('filter through different types as traversable', async () => {
    const filtered1: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'mixed',
      true,
      't',
      transactionID,
    );
    expect(filtered1).toHaveLength(2);
    expect(documentsEqual(filtered1.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filtered1.at(1) as Document, doc2)).toBeTruthy();

    const filtered2: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'mixed',
      false,
      7,
      transactionID,
    );
    expect(filtered2).toHaveLength(1);
    expect(documentsEqual(filtered2.at(0) as Document, doc3)).toBeTruthy();
  });
  it('filter through different types as non-traversable', async () => {
    const filtered1: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'mixed',
      true,
      't',
      transactionID,
    );
    expect(filtered1).toHaveLength(2);
    expect(documentsEqual(filtered1.at(0) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filtered1.at(1) as Document, doc2)).toBeTruthy();

    const filtered2: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'mixed',
      false,
      7,
      transactionID,
    );
    expect(filtered2).toHaveLength(1);
    expect(documentsEqual(filtered2.at(0) as Document, doc3)).toBeTruthy();
  });
  it('filter startvalue is inclusive', async () => {
    const filtered: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'id',
      3,
      100,
      transactionID,
    );
    expect(filtered).toHaveLength(3);
    expect(documentsEqual(filtered.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filtered.at(2) as Document, doc3)).toBeTruthy();

    const filteredNonTraversable: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'id',
      3,
      100,
      transactionID,
    );
    expect(filteredNonTraversable).toHaveLength(3);
    expect(documentsEqual(filteredNonTraversable.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(filteredNonTraversable.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filteredNonTraversable.at(2) as Document, doc3)).toBeTruthy();
  });
  it('filter endvalue is inclusive', async () => {
    const filtered: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'id',
      3,
      8,
      transactionID,
    );
    expect(filtered).toHaveLength(3);
    expect(documentsEqual(filtered.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(filtered.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filtered.at(2) as Document, doc3)).toBeTruthy();

    const filteredNonTraversable: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'id',
      3,
      8,
      transactionID,
    );
    expect(filteredNonTraversable).toHaveLength(3);
    expect(documentsEqual(filteredNonTraversable.at(0) as Document, doc2)).toBeTruthy();
    expect(documentsEqual(filteredNonTraversable.at(1) as Document, doc1)).toBeTruthy();
    expect(documentsEqual(filteredNonTraversable.at(2) as Document, doc3)).toBeTruthy();
  });
  it('filter on startvalue equal to endvalue returns document with this value', async () => {
    const filtered: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'id',
      3,
      3,
      transactionID,
    );
    expect(filtered).toHaveLength(1);
    expect(documentsEqual(filtered.at(0) as Document, doc2)).toBeTruthy();

    const filteredNonTraversable: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'id',
      3,
      3,
      transactionID,
    );
    expect(filteredNonTraversable).toHaveLength(1);
    expect(documentsEqual(filteredNonTraversable.at(0) as Document, doc2)).toBeTruthy();
  });
  it('filter on startvalue larger than endvalue throws error', async () => {
    void (await expect(
      servermodules.filterTraversable(db, 'filterCollection', 'id', 5, 3, transactionID),
    ).rejects.toThrow());
    void (await expect(
      servermodules.filterTraversable(db, 'filterCollection', 'id', 'string', 3, transactionID),
    ).rejects.toThrow());
    void (await expect(
      servermodules.filterTraversable(db, 'filterCollection', 'id', true, false, transactionID),
    ).rejects.toThrow());
    void (await expect(
      servermodules.filterNonTraversable(db, 'filterCollection', 'id', 5, 3, transactionID),
    ).rejects.toThrow());
    void (await expect(
      servermodules.filterNonTraversable(db, 'filterCollection', 'id', 'string', 3, transactionID),
    ).rejects.toThrow());
    void (await expect(
      servermodules.filterNonTraversable(db, 'filterCollection', 'id', true, false, transactionID),
    ).rejects.toThrow());
  });
  it('filter on a field not present in all documents, will not return these documents', async () => {
    const filtered: Array<Document> = await servermodules.filterTraversable(
      db,
      'filterCollection',
      'unique',
      0,
      2,
      transactionID,
    );
    expect(filtered).toHaveLength(1);
    expect(documentsEqual(filtered.at(0) as Document, doc1)).toBeTruthy();

    const filteredNonTraversable: Array<Document> = await servermodules.filterNonTraversable(
      db,
      'filterCollection',
      'unique',
      0,
      2,
      transactionID,
    );
    expect(filteredNonTraversable).toHaveLength(1);
    expect(documentsEqual(filteredNonTraversable.at(0) as Document, doc1)).toBeTruthy();
  });
  it('value comparison', () => {
    expect(servermodules.compareValues(false, false)).toEqual(0);
    expect(servermodules.compareValues(false, true)).toBeLessThan(0);
    expect(servermodules.compareValues(false, 5)).toBeLessThan(0);
    expect(servermodules.compareValues(false, 'a')).toBeLessThan(0);

    expect(servermodules.compareValues(4, true)).toBeGreaterThan(0);
    expect(servermodules.compareValues(4, 4)).toBe(0);
    expect(servermodules.compareValues(4, 5)).toBeLessThan(0);
    expect(servermodules.compareValues(4, 'a')).toBeLessThan(0);

    expect(servermodules.compareValues('b', true)).toBeGreaterThan(0);
    expect(servermodules.compareValues('b', 5)).toBeGreaterThan(0);
    expect(servermodules.compareValues('b', 'a')).toBeGreaterThan(0);
    expect(servermodules.compareValues('b', 'b')).toBe(0);

    expect(servermodules.compareValues(5, Buffer.alloc(5))).toBeGreaterThan(0);
  });
  it('paginated filter ascending', async () => {
    const paginatedFilteredCollection = await servermodules.filterTraversablePaginated(
      db,
      'filterPageCollection',
      'field',
      'b',
      'e',
      true,
      'b',
      'b',
      3,
      true,
      transactionID,
    );
    expect(paginatedFilteredCollection).toHaveLength(3);
    expect(documentsEqual(paginatedFilteredCollection[0], docB)).toBeTruthy();
    expect(documentsEqual(paginatedFilteredCollection[1], docC)).toBeTruthy();
    expect(documentsEqual(paginatedFilteredCollection[2], docD)).toBeTruthy();
  });
  it('paginated filter descending and exclusive', async () => {
    const paginatedFilteredCollection = await servermodules.filterTraversablePaginated(
      db,
      'filterPageCollection',
      'field',
      'd',
      'a',
      false,
      'c',
      'c',
      100,
      false,
      transactionID,
    );
    expect(paginatedFilteredCollection).toHaveLength(2);
    expect(documentsEqual(paginatedFilteredCollection[0], docB)).toBeTruthy();
    expect(documentsEqual(paginatedFilteredCollection[1], docA)).toBeTruthy();
  });
  it('paginated filter with bad starting values for page throws error 1', async () => {
    void (await expect(
      servermodules.filterTraversablePaginated(
        db,
        'filterPageCollection',
        'field',
        'd',
        'f',
        true,
        'c',
        'c',
        100,
        true,
        transactionID,
      ),
    ).rejects.toThrow());
  });
  it('paginated filter with bad starting values for page throws error 2', async () => {
    void (await expect(
      servermodules.filterTraversablePaginated(
        db,
        'filterPageCollection',
        'field',
        'b',
        'a',
        false,
        'c',
        'c',
        100,
        true,
        transactionID,
      ),
    ).rejects.toThrow());
  });
  it('paginated filter with bad starting values for page throws error 3', async () => {
    void (await expect(
      servermodules.filterTraversablePaginated(
        db,
        'filterPageCollection',
        'field',
        'a',
        'b',
        true,
        'c',
        'c',
        100,
        true,
        transactionID,
      ),
    ).rejects.toThrow());
  });
  it('paginated filter with bad starting values for page throws error 4', async () => {
    void (await expect(
      servermodules.filterTraversablePaginated(
        db,
        'filterPageCollection',
        'field',
        'f',
        'd',
        false,
        'c',
        'c',
        100,
        true,
        transactionID,
      ),
    ).rejects.toThrow());
  });
});

describe('test helper functions', () => {
  const doc1 = createDocument(
    createField('id', 'Paris'),
    createField('Population', 123456),
    createField('Is_capital', true),
  );

  const doc2 = createDocument(
    createField('id', 'Paris'), // Not equal to doc1, different value
    createField('Population', 123456),
    createField('Is_capital', false),
  );

  const doc3 = createDocument(
    createField('id', 'Paris'),
    createField('Population', 123456),
    createField('Is_capital', true),
    createField('River', 'Seine'), // Not equal to doc1, extra field
  );

  const doc4 = createDocument(
    createField('Population', 123456),
    createField('Is_capital', true),
    createField('id', 'Paris'), // Equal to doc1, order doesn't matter
  );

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

  it('get value of field', () => {
    expect(servermodules.getValueOfField(doc1, 'id')).toBe('Paris');
    expect(servermodules.getValueOfField(doc1, 'nonExistentField')).toBe(undefined);
  });

  it('document values matching', () => {
    expect(
      servermodules.documentValuesMatching(
        doc1,
        doc2,
        new Map<string, string>([
          ['id', 'id'],
          ['Population', 'Population'],
        ]),
      ),
    ).toBeTruthy();
    expect(
      servermodules.documentValuesMatching(
        doc1,
        doc2,
        new Map<string, string>([
          ['id', 'id'],
          ['Population', 'Population'],
          ['Is_capital', 'Is_capital'],
        ]),
      ),
    ).toBeFalsy();
  });

  it('deepclones', () => {
    const field: Field = { name: 'number', value: 5 };
    const fieldClone: Field = servermodules.cloneField(field);
    expect(field === fieldClone).toBeFalsy();
    expect(fieldsEqual(field, fieldClone)).toBeTruthy();

    const doc1Clone: Document = servermodules.deepCloneDocument(doc1);
    expect(doc1 === doc1Clone).toBeFalsy();
    expect(documentsEqual(doc1, doc1Clone)).toBeTruthy();
    for (const originalField of doc1) {
      for (const cloneField of doc1Clone) {
        expect(originalField === cloneField).toBeFalsy();
      }
    }

    const collClone: Collection = servermodules.deepCloneCollection(coll);
    expect(coll === collClone).toBeFalsy();
    expect(collectionsEqual(coll, collClone)).toBeTruthy();
    expect(coll.name).toBe(collClone.name);
    for (const originalDocument of coll.documents) {
      for (const cloneDocument of collClone.documents) {
        expect(originalDocument === cloneDocument).toBeFalsy();
        for (const originalField of originalDocument) {
          for (const cloneField of cloneDocument) {
            expect(originalField === cloneField).toBeFalsy();
          }
        }
      }
    }
  });
});

describe('test pagination', async () => {
  const setup = await setupDatabase();
  const db = setup.database;
  const transactionID = setup.transactionID;

  const doc1: Document = createDocument(createField('id', 'a'));

  const doc2: Document = createDocument(createField('id', 'b'));

  const doc3: Document = createDocument(createField('id', 'c'));

  await db.createEmptyCollection('pageCollection', transactionID);
  await db.createDocument(doc1, 'pageCollection', transactionID);
  await db.createDocument(doc2, 'pageCollection', transactionID);
  await db.createDocument(doc3, 'pageCollection', transactionID);

  it('paginating a collection 1', async () => {
    const page = await servermodules.paginate(db, 'pageCollection', true, 'a', 1, true, transactionID);
    expect(page).toHaveLength(1);
    expect(documentsEqual(page[0], doc1)).toBeTruthy();
  });

  it('paginating a collection 2', async () => {
    const page = await servermodules.paginate(db, 'pageCollection', false, 'b', 2000, true, transactionID);
    expect(page).toHaveLength(2);
    expect(documentsEqual(page[0], doc2)).toBeTruthy();
    expect(documentsEqual(page[1], doc1)).toBeTruthy();
  });

  it('exclusive paginating a collection', async () => {
    const page = await servermodules.paginate(db, 'pageCollection', false, 'b', 2000, false, transactionID);
    expect(page).toHaveLength(1);
    expect(documentsEqual(page[0], doc1)).toBeTruthy();
  });

  it('paginating throws error', async () => {
    void (await expect(
      servermodules.paginate(db, 'pageCollection', true, 'c', 0, true, transactionID),
    ).rejects.toThrow());
  });
});

export function fieldsEqual(field1: Field, field2: Field): boolean {
  return field1.name === field2.name && field1.value === field2.value;
}

export function documentsEqual(document1: Document, document2: Document): boolean {
  if (document1.size !== document2.size) {
    return false;
  }
  for (const field of document1) {
    if (!document2.has(field[0]) || document2.get(field[0]) !== field[1]) {
      return false;
    }
  }
  return true;
}

export function collectionContainsDocument(collection: Collection, document: Document): boolean {
  for (const doc of collection.documents) {
    if (documentsEqual(doc, document)) {
      return true;
    }
  }
  return false;
}

export function collectionsEqual(collection1: Collection, collection2: Collection): boolean {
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
