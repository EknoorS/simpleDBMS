// @author Vladislav Morozov, Arnaud Vauterin
// @date 2025-5-18

import assert from 'node:assert';
import { RealFile } from './file.mjs';
import { Database, type Value } from './simpledbms.mjs';
import { readFileSync } from 'fs';
import { createUser, setupAuthCollections, USERCOLLECTIONNAME } from './servermodules/auth.mjs';

async function main() {
  // Path name of the db file
  const filePath = './src/database.db';
  // THIS WILL DELETE THE EXISTING DATABASE!!!

  const rf = new RealFile(filePath);
  try {
    await rf.open();
  } catch {
    await rf.create();
  }
  await rf.truncate(0);
  await rf.sync();
  const db = await Database.open(rf);

  await setupAuthCollections(db);

  let transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME]));
  if ((await db.getCollection(USERCOLLECTIONNAME, transactionID))?.documents.size === 0) {
    const firstAdminUser = 'admin';
    const firstAdminPassword = 'admin';
    await createUser(db, firstAdminUser, firstAdminPassword, transactionID);
  }
  await db.commit(transactionID);

  transactionID = await db.startTransaction(new Set());
  assert(transactionID !== undefined);

  const wordFile = readFileSync('src/demo-db-files/10000words.csv', 'utf8');
  const words = wordFile.trim().split('\n');
  console.log(words.length);

  //Make a searchable collection with city names and an index
  let colName = `!WordsIndex`;
  await db.createEmptyCollection(colName, transactionID);
  await db.buildHNSWIndex(colName, transactionID);
  console.log('Inserting words index...');
  for (const w of words) {
    await db.createDocument(new Map([['id', w]]), colName, transactionID);
  }
  await giveFullPermission(db, colName, transactionID);

  //Make a searchable collection with city names no index
  colName = `!Words`;
  await db.createEmptyCollection(colName, transactionID);
  console.log('Inserting words...');
  for (const w of words) {
    await db.createDocument(new Map([['id', w]]), colName, transactionID);
  }
  await giveFullPermission(db, colName, transactionID);

  // Make a collection for showing images
  colName = 'images';
  await db.createEmptyCollection(colName, transactionID);
  const image = readFileSync('src/demo-db-files/img-demo-db.txt', 'utf-8');
  await db.createDocument(
    new Map([
      ['id', 'working hard'],
      ['_image', image],
    ]),
    colName,
    transactionID,
  );
  await giveFullPermission(db, colName, transactionID);

  //Make two collections to show join paged
  colName = 'Join1';
  await db.createEmptyCollection(colName, transactionID);
  await insertJoinableDocuments(db, colName, transactionID, 1000);
  await giveFullPermission(db, colName, transactionID);
  colName = 'Join2';
  await db.createEmptyCollection(colName, transactionID);
  await insertJoinableDocuments(db, colName, transactionID, 1000);
  await giveFullPermission(db, colName, transactionID);

  await db.commit(transactionID);
}

async function insertJoinableDocuments(db: Database, colName: string, transactionID: number, amount: number) {
  let id = 'aaa';
  let counter = 0;
  while (id !== 'zzz' && counter <= amount) {
    counter++;
    await db.createDocument(
      new Map<string, Value>([
        ['id', id],
        ['field', Math.floor(Math.random() * 100)],
      ]),
      colName,
      transactionID,
    );
    let index = 0;
    let code = id.charCodeAt(id.length - index - 1);
    while (index < id.length) {
      if (code < 'z'.charCodeAt(0)) {
        break;
      }
      id = id.slice(0, id.length - index - 1) + 'a' + id.slice(id.length - index);
      index++;
      code = id.charCodeAt(id.length - index - 1);
    }
    id = id.slice(0, id.length - index - 1) + String.fromCharCode(code + 1) + id.slice(id.length - index);
  }
}

async function giveFullPermission(db: Database, colName: string, transactionID: number) {
  await db.setCollectionPermission(colName, 'admin', 'valid', true, transactionID);
  await db.setCollectionPermission(colName, 'admin', 'read', true, transactionID);
  await db.setCollectionPermission(colName, 'admin', 'write', true, transactionID);
}

const start = new Date().getTime();
main()
  .then(() => {
    console.log('Commited!');
    console.log('Time:', new Date().getTime() - start);
  })
  .catch((error) => {
    console.error(error);
  });
