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

  //Make a searchable collection with all country names
  let colName = `!Countries`;
  await db.createEmptyCollection(colName, transactionID);
  // prettier-ignore
  for (const c of ["Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua and Barbuda", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana", "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cabo Verde", "Cambodia", "Cameroon", "Canada", "Central African Republic", "Chad", "Chile", "China", "Colombia", "Comoros", "Congo Democratic Republic of the", "Congo, Republic of the", "Costa Rica", "Cote d Ivoire", "Croatia", "Cuba", "Cyprus", "Czechia", "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Fiji", "Finland", "France", "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea Bissau", "Guyana", "Haiti", "Honduras", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania", "Mauritius", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar", "Namibia", "Nauru", "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Korea", "North Macedonia", "Norway", "Oman", "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia", "Rwanda", "Saint Kitts and Nevis", "Saint Lucia", "Saint Vincent and the Grenadines", "Samoa", "San Marino", "Sao Tome and Principe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone", "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea", "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor Leste", "Togo", "Tonga", "Trinidad and Tobago", "Tunisia", "Turkey", "Turkmenistan", "Tuvalu", "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States of America", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe"]) {
      await db.createDocument(new Map([["id", c]]), colName, transactionID);
  }
  await db.buildHNSWIndex('!Countries', transactionID);
  await giveFullPermission(db, colName, transactionID);

  // Make a collection for showing images
  colName = 'images';
  await db.createEmptyCollection(colName, transactionID);
  const image = readFileSync('src/img-demo-db.txt', 'utf-8');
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

main()
  .then(() => {
    console.log('Commited!');
  })
  .catch((error) => {
    console.error(error);
  });
