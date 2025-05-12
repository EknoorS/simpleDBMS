// @author Ilias Deschuyter
// @date 2025-5-12

import { RealFile } from '../file.mjs';
import { Database } from '../simpledbms.mjs';

// Path name of existing db file to bulk insert into
const filePath = '/mnt/e/large-data-test.db';
// Path name of JSONL file for insert
const docPath = '/mnt/e/simplewiki-latest-pages-articles/simplewiki-latest-pages-articles.jsonl';
// Collection name
const colName = 'simpleWiki';

const rf = new RealFile(filePath);
await rf.open();
const db = await Database.open(rf);

await db.createCollectionBulk(docPath, colName);
console.log('Bulk insert complete!');

await db.commit(-1);
console.log('Commited!');
