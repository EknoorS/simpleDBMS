import { describe, bench } from 'vitest';
import * as servermodules from '../servermodules/dataprocessing.mjs';
import { Database, type Document, type Field, type Value } from '../simpledbms.mjs';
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
  return { dbFile, database };
};
const minVal = -1000;
const maxVal = 1000;

const benchmarks = [{ n: 10 }, { n: 100 }, { n: 500 }, { n: 1000 }];

describe.sequential.each(benchmarks)(`Joining`, async ({ n }) => {
  const setup = await setupDatabase();
  const db = setup.database;
  await db.createEmptyCollection('coll1');
  await db.createEmptyCollection('coll2');
  for (let i = 0; i <= n; i++) {
    await db.createDocument(
      createDocument(createField('id', i), createField('val1', getRandomInt(minVal, maxVal))),
      'coll1',
    );
  }
  for (let i = 0; i <= n; i++) {
    await db.createDocument(
      createDocument(createField('id', i), createField('val2', getRandomInt(minVal, maxVal))),
      'coll2',
    );
  }

  bench('join traversable n: ' + n, async () => {
    await servermodules.joinOnTraversables(db, 'coll1', 'coll2', 'val1', 'val2', new Map<string, string>());
  });
  bench('join non-traversable n: ' + n, async () => {
    await servermodules.joinOnNonTraversables(db, 'coll1', 'coll2', new Map<string, string>([['val2', 'val1']]));
  });
});

describe.sequential.each(benchmarks)(`Sorting`, async ({ n }) => {
  const setup = await setupDatabase();
  const db = setup.database;
  await db.createEmptyCollection('coll1');
  await db.createEmptyCollection('coll2');
  for (let i = 0; i <= n; i++) {
    await db.createDocument(
      createDocument(createField('id', i), createField('val1', getRandomInt(minVal, maxVal))),
      'coll1',
    );
  }

  bench('sort non-traversable n:' + n, async () => {
    await servermodules.sortNonTraversable(db, 'coll1', 'val1', true);
  });

  bench('sort traversable n:' + n, async () => {
    await servermodules.sortTraversable(db, 'coll1', 'val1', true);
  });
});

describe.sequential.each(benchmarks)(`Filtering`, async ({ n }) => {
  const setup = await setupDatabase();
  const db = setup.database;
  await db.createEmptyCollection('coll1');
  await db.createEmptyCollection('coll2');
  for (let i = 0; i <= n; i++) {
    await db.createDocument(
      createDocument(createField('id', i), createField('val1', getRandomInt(minVal, maxVal))),
      'coll1',
    );
  }

  bench('filter traversable n:' + n, async () => {
    await servermodules.filterTraversable(db, 'coll1', 'val1', minVal / 2, maxVal / 2);
  });

  bench('filter non-traversable n:' + n, async () => {
    await servermodules.filterNonTraversable(db, 'coll1', 'val1', minVal / 2, maxVal / 2);
  });
});
describe.sequential.each(benchmarks)(`Filtering one value`, async ({ n }) => {
  const setup = await setupDatabase();
  const db = setup.database;
  await db.createEmptyCollection('coll1');
  await db.createEmptyCollection('coll2');
  for (let i = 0; i <= n; i++) {
    await db.createDocument(
      createDocument(createField('id', i), createField('val1', getRandomInt(minVal, maxVal))),
      'coll1',
    );
  }

  bench('filter one value traversable n:' + n, async () => {
    await servermodules.filterTraversable(db, 'coll1', 'val1', minVal / 2, minVal / 2);
  });

  bench('filter one value non-traversable n:' + n, async () => {
    await servermodules.filterNonTraversable(db, 'coll1', 'val1', minVal / 2, minVal / 2);
  });
});

function getRandomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
