import { test, expect, describe, bench } from 'vitest';
import * as servermodules from './servermodules.mjs';
import { Database, type Collection, type Document, type Field, type Value } from './simpledbms.mjs';
import { MockFile } from './file.mjs';
import { collectionsEqual } from './servermodules.test.mjs';

// Helper functions
const createField = (name: string, value: Value): Field => ({ name, value });
const createDocument = (...fields: Field[]): Document => new Set(fields) as Document;
const setupDatabase = async () => {
  const dbFile = new MockFile();
  await dbFile.open();
  const database = await Database.open(dbFile);
  return { dbFile, database };
};

const N = 2000;
const setup = await setupDatabase();
const db = setup.database;
await db.createEmptyCollection('coll1');
await db.createEmptyCollection('coll2');

for (let i = 0; i <= N; i++) {
  await db.createDocument(
    createDocument(createField('id', i), createField('val1', getRandomInt(-1000, 1000))),
    'coll1',
  );
  await db.createDocument(
    createDocument(createField('id', i), createField('val2', getRandomInt(-1000, 1000))),
    'coll2',
  );
}

describe('Joining bench', () => {
  bench('join traversable', async () => {
    await servermodules.joinOnTraversables(db, 'coll1', 'coll2', 'val1', 'val2', new Map<string, string>());
  });

  bench('join non-traversable', async () => {
    await servermodules.joinOnNonTraversables(db, 'coll1', 'coll2', new Map<string, string>([['val2', 'val1']]));
  });
});

describe('Sorting bench', () => {
  bench('sort traversable', async () => {
    await servermodules.sortTraversable(db, 'coll1', 'val1', true);
  });

  bench('sort non-traversable', async () => {
    await servermodules.sortNonTraversable(db, 'coll1', 'val1', true);
  });
});

describe('Filtering bench', () => {
  bench('filter traversable', async () => {
    await servermodules.filterTraversable(db, 'coll1', 'val1', N / 4, (N / 4) * 3);
  });

  bench('filter non-traversable', async () => {
    await servermodules.filterNonTraversable(db, 'coll1', 'val1', N / 4, (N / 4) * 3);
  });
});

function getRandomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
