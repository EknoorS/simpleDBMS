// @author Ward Van Nuffelen
// @date 2024-12-06

import { describe, bench } from 'vitest';
import { RealFile } from '../file.mjs';
import { PageTableFile } from '../freeblockfile.mjs';
import { Database, type Document, type Field } from '../simpledbms.mjs';
import * as path from 'node:path';

const filePath = path.join(__dirname, 'database-file.test');
const file = new RealFile(filePath);
await file.create();
await file.truncate(0);

async function createDatabaseForGetting(
  amountOfCollections: number,
  amountOfDocuments: number,
  amountOfFields: number,
) {
  const db = await createDatabaseCollectionsForMutating(amountOfCollections);
  const names = await db.getCollectionNames();
  for (const collection of names) {
    for (let i = 0; i < amountOfDocuments; i++) {
      const field = { name: 'id', value: i.toString() };
      const doc = new Set<Field>();
      doc.add(field);
      for (let j = 0; j < amountOfFields - 1; j++) {
        const f = { name: j.toString(), value: j };
        doc.add(f);
      }
      await db.createDocument(doc, collection);
    }
  }
  return db;
}

async function createDatabaseCollectionsForMutating(amountOfCollections: number) {
  await file.truncate(0);
  const blockFile = await PageTableFile.open(file);
  const db = Database.openFromBlockfile(blockFile);

  for (let i = 0; i < amountOfCollections; i++) {
    await db.createEmptyCollection(i.toString());
  }
  return db;
}

async function createDatabaseDocumentsForMutating(amountOfDocuments: number) {
  await file.truncate(0);
  const blockFile = await PageTableFile.open(file);
  const db: Database = Database.openFromBlockfile(blockFile);

  await db.createEmptyCollection('name');
  for (let i = 0; i < amountOfDocuments; i++) {
    const field1 = { name: 'id', value: i.toString() };
    const field2 = { name: 'population', value: i };
    const doc = new Set<Field>();
    doc.add(field1).add(field2);
    await db.createDocument(doc, 'name');
  }
  const field1 = { name: 'id', value: amountOfDocuments.toString() };
  const field2 = { name: 'population', value: amountOfDocuments };
  const doc = new Set<Field>() as Document;
  doc.add(field1).add(field2);
  return { database: db, document: doc };
}

async function createDatabaseFieldsForMutating(amountOfDocuments: number) {
  await file.truncate(0);
  const blockFile = await PageTableFile.open(file);
  const db: Database = Database.openFromBlockfile(blockFile);

  await db.createEmptyCollection('name');
  for (let i = 0; i < amountOfDocuments; i++) {
    const field1 = { name: 'id', value: i.toString() };
    const field2 = { name: 'population', value: i };
    const doc = new Set<Field>();
    doc.add(field1).add(field2);
    await db.createDocument(doc, 'name');
  }
  const field1 = { name: 'id', value: amountOfDocuments.toString() };
  const field2 = { name: 'population', value: amountOfDocuments };
  const doc = new Set<Field>() as Document;
  doc.add(field1).add(field2);
  return db;
}

// Run benchmarks
const benchmarks1 = [{ n: 0 }, { n: 1 }, { n: 10 }, { n: 100 }, { n: 1000 }, { n: 10000 }];
console.log(`Compare creating and deleting a Collection, Database already having "n" Collections`);
describe.sequential.each(benchmarks1)(
  `Compare creating and deleting a Collection, Database already having "n" Collections`,
  async ({ n }) => {
    const d = await createDatabaseCollectionsForMutating(n);
    bench(`Create + delete Collection ; n=${n}`, async () => {
      await d.createEmptyCollection('name');
      await d.deleteCollection('name');
    });
  },
);

console.log(`Compare creating and deleting a Document, Database already having "n" Documennts in the Collection`);
describe.sequential.each(benchmarks1)(
  `Compare creating and deleting a Document, Database already having "n" Documennts in the Collection`,
  async ({ n }) => {
    const { database: d, document: doc } = await createDatabaseDocumentsForMutating(n);
    bench(`Create + delete Document ; n=${n}`, async () => {
      await d.createDocument(doc, 'name');
      await d.deleteDocument(n.toString(), 'name');
    });
  },
);

console.log(
  `Compare adding and deleting a traversable Field, Database already having "n" Documents in the Collection that have that Field`,
);
describe.sequential.each(benchmarks1)(
  `Compare adding and deleting a traversable Field, Database already having "n" Documents in the Collection that have that Field`,
  async ({ n }) => {
    const d = await createDatabaseFieldsForMutating(n);
    bench(`Create + delete Field ; n=${n}`, async () => {
      await d.addField('name', (n - 1).toString(), { name: 'new', value: true });
      await d.deleteField('name', (n - 1).toString(), 'new');
    });
  },
);

console.log(
  `Compare changing value of traversable Field, Database already having "n" Documents in the Collection that have that Field`,
);
let globalValue = 0;
describe.sequential.each(benchmarks1)(
  `Compare changing value of traversable Field, Database already having "n" Documents in the Collection that have that Field`,
  async ({ n }) => {
    globalValue = 0;
    const d = await createDatabaseFieldsForMutating(n);
    bench(`Change Field value ; n=${n}`, async () => {
      await d.changeFieldValue('name', (n - 1).toString(), 'population', globalValue);
      globalValue++;
    });
  },
);

const benchmarks2 = [
  { n: 0, m: 20, l: 5 },
  { n: 1, m: 20, l: 5 },
  { n: 10, m: 20, l: 5 },
  { n: 100, m: 20, l: 5 },
  { n: 1000, m: 20, l: 5 },
  { n: 10000, m: 20, l: 5 },
];
console.log(
  `Compare getting Database, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
);
describe.sequential.each(benchmarks2)(
  `Compare getting Database, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
  async ({ n, m, l }) => {
    const d = await createDatabaseForGetting(n, m, l);
    bench(`Get Database ; n=${n}, m=${m}, l=${l}`, async () => {
      await d.getDatabase();
    });
  },
);

const benchmarks3 = [
  { n: 10, m: 0, l: 5 },
  { n: 10, m: 1, l: 5 },
  { n: 10, m: 10, l: 5 },
  { n: 10, m: 100, l: 5 },
  { n: 10, m: 1000, l: 5 },
  { n: 10, m: 10000, l: 5 },
];
console.log(
  `Compare getting Collection, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
);
describe.sequential.each(benchmarks3)(
  `Compare getting Collection, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
  async ({ n, m, l }) => {
    const d = await createDatabaseForGetting(n, m, l);
    bench(`Get Collection ; n=${n}, m=${m}, l=${l}`, async () => {
      await d.getCollection('0');
    });
  },
);

const benchmarks4 = [
  { n: 10, m: 0, l: 5 },
  { n: 10, m: 1, l: 5 },
  { n: 10, m: 10, l: 5 },
  { n: 10, m: 100, l: 5 },
  { n: 10, m: 1000, l: 5 },
  { n: 10, m: 10000, l: 5 },
  { n: 10, m: 20, l: 1 },
  { n: 10, m: 20, l: 5 },
  { n: 10, m: 20, l: 10 },
  { n: 10, m: 20, l: 20 },
  { n: 10, m: 20, l: 50 },
];
console.log(
  `Compare getting Document, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
);
describe.sequential.each(benchmarks4)(
  `Compare getting Document, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
  async ({ n, m, l }) => {
    const d = await createDatabaseForGetting(n, m, l);
    bench(`Get Document ; n=${n}, m=${m}, l=${l}`, async () => {
      await d.getDocument('0', '0');
    });
  },
);

const benchmarks5 = [
  { n: 10, m: 20, l: 1 },
  { n: 10, m: 20, l: 5 },
  { n: 10, m: 20, l: 10 },
  { n: 10, m: 20, l: 20 },
  { n: 10, m: 20, l: 50 },
  { n: 10, m: 20, l: 100 },
];
console.log(
  `Compare getting Field, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
);
describe.sequential.each(benchmarks5)(
  `Compare getting Field, Database with "n" Collections and "m" Documents per Collection and "l" Fields per Documents`,
  async ({ n, m, l }) => {
    const d = await createDatabaseForGetting(n, m, l);
    bench(`Get Field ; n=${n}, m=${m}, l=${l}`, async () => {
      await d.getDocument('0', '0');
    });
  },
);
