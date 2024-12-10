// @author Ward Van Nuffelen
// @date 2024-12-09

import { describe, bench } from 'vitest';
import { RealFile } from '../file.mjs';
import { PageTableFile } from '../freeblockfile.mjs';
import { Database, type Document, type Field } from '../simpledbms.mjs';
import * as path from 'node:path';

async function createDatabaseForGetting(
  amountOfCollections: number,
  amountOfDocuments: number,
  amountOfFields: number,
  file: RealFile,
) {
  const db = await createDatabaseCollectionsForMutating(amountOfCollections, file);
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

async function createDatabaseCollectionsForMutating(amountOfCollections: number, file: RealFile) {
  await file.truncate(0);
  const blockFile = await PageTableFile.open(file);
  const db = Database.openFromBlockfile(blockFile);

  for (let i = 0; i < amountOfCollections; i++) {
    await db.createEmptyCollection(i.toString());
  }
  return db;
}

async function createDatabaseDocumentsForMutating(amountOfDocuments: number, file: RealFile) {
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
  return db;
}

async function createDatabaseFieldsForMutating(amountOfDocuments: number, file: RealFile) {
  await file.truncate(0);
  const blockFile = await PageTableFile.open(file);
  const db: Database = Database.openFromBlockfile(blockFile);

  await db.createEmptyCollection('name');
  for (let i = 0; i <= amountOfDocuments; i++) {
    const field1 = { name: 'id', value: i.toString() };
    const field2 = { name: 'population', value: i };
    const doc = new Set<Field>();
    doc.add(field1).add(field2);
    await db.createDocument(doc, 'name');
  }
  return db;
}
async function createDatabaseForTraversing(amountOfDocuments: number, file: RealFile) {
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
  return db;
}

// Run benchmarks
describe.each([1, 10, 100, 1000, 10000])(`create delete collection (#colls)`, (n) => {
  let d: Database;
  bench(
    `create_delete_empty_collection_(#collection) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-1.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseCollectionsForMutating(n, file);
        }
        task.fn = async () => {
          await d.createEmptyCollection('name');
          await d.deleteCollection('name');
        };
      },
    },
  );
});

describe.each([1, 10, 100, 1000, 10000])(`create delete document (#docs)`, (n) => {
  let d: Database;
  let doc: Document;
  bench(
    `create_delete_document_(#docs) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-2.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseDocumentsForMutating(n, file);
        }
        if (doc === undefined) {
          const field1 = { name: 'id', value: true };
          const field2 = { name: 'population', value: true };
          doc = new Set<Field>() as Document;
          doc.add(field1).add(field2);
        }
        task.fn = async () => {
          await d.createDocument(doc, 'name');
          await d.deleteDocument(true, 'name');
        };
      },
    },
  );
});
describe.each([1, 10, 100, 1000, 10000])(`add delete field (#docs)`, (n) => {
  let d: Database;
  bench(
    `add_delete_field_(#docs) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-3.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseFieldsForMutating(n, file);
        }
        task.fn = async () => {
          await d.addField('name', (n - 1).toString(), { name: 'new', value: true });
          await d.deleteField('name', (n - 1).toString(), 'new');
        };
      },
    },
  );
});

let globalValue = 0;
describe.each([1, 10, 100, 1000, 10000])(`modify field (#docs)`, (n) => {
  let d: Database;
  bench(
    `modify_field_(#docs) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-4.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseFieldsForMutating(n, file);
        }
        globalValue = 0;
        task.fn = async () => {
          await d.changeFieldValue('name', (n - 1).toString(), 'population', globalValue);
          globalValue++;
        };
      },
    },
  );
});

describe.each([1, 10, 100, 1000])(`get database (#colls)`, (n) => {
  let d: Database;
  bench(
    `get_database_(#colls) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-5.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForGetting(n, 20, 5, file);
        }
        task.fn = async () => {
          await d.getDatabase();
        };
      },
    },
  );
});

describe.each([1, 10, 100, 1000, 10000])(`get collection (#colls)`, (n) => {
  let d: Database;
  bench(
    `get_collection_(#colls) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-6.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForGetting(n, 10, 5, file);
        }
        task.fn = async () => {
          await d.getCollection('0');
        };
      },
    },
  );
});

describe.each([1, 10, 100, 1000, 10000])(`get collection (#docs)`, (n) => {
  let d: Database;
  bench(
    `get_collection_(#docs) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-7.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForGetting(1, n, 5, file);
        }
        task.fn = async () => {
          await d.getCollection('0');
        };
      },
    },
  );
});

describe.each([1, 10, 100, 1000, 10000])(`get document (#docs)`, (n) => {
  let d: Database;
  bench(
    `get_document_(#docs) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-8.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForGetting(1, n, 5, file);
        }
        task.fn = async () => {
          await d.getDocument('0', '0');
        };
      },
    },
  );
});

describe.each([1, 5, 10, 20, 50, 100])(`get document (#fields)`, (n) => {
  let d: Database;
  bench(
    `get_document_(#fields) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-9.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForGetting(10, 20, n, file);
        }
        task.fn = async () => {
          await d.getDocument('0', '0');
        };
      },
    },
  );
});

describe.each([1, 5, 10, 20, 50, 100])(`get field (#fields)`, (n) => {
  let d: Database;
  bench(
    `get_field_(#fields) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-10.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForGetting(10, 20, n, file);
        }
        task.fn = async () => {
          await d.getDocument('0', '0');
        };
      },
    },
  );
});

describe.each([1, 5, 10, 50, 100, 500, 1000, 5000, 10000])(`traverse collection (#docs with field)`, (n) => {
  let d: Database;
  bench(
    `taverse_collection_up_(#docs) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-11.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForTraversing(n, file);
        }

        task.fn = async () => {
          const c = await d.createCursor(
            'name',
            'population',
            { value: -1, id: false },
            { value: n + 1, id: true },
            true,
            undefined,
          );
          while ((await c.advanceCursor())[0]) await c.retrieveDocument();
        };
      },
    },
  );
});

describe.each([1, 5, 10, 50, 100, 500, 1000, 5000, 10000])(`traverse collection down (#docs with field)`, (n) => {
  let d: Database;
  bench(
    `taverse_collection_down_(#docs) n=${n}`,
    () => {
      console.error('unreachable');
    },
    {
      setup: async (task) => {
        if (d === undefined) {
          const filePath = path.join(__dirname, 'database-file-10.test');
          const file = new RealFile(filePath);
          await file.create();
          await file.truncate(0);
          d = await createDatabaseForTraversing(n, file);
        }

        task.fn = async () => {
          const c = await d.createCursor(
            'name',
            'population',
            { value: -1, id: false },
            { value: n + 1, id: true },
            false,
            undefined,
          );
          while ((await c.advanceCursor())[0]) await c.retrieveDocument();
        };
      },
    },
  );
});
