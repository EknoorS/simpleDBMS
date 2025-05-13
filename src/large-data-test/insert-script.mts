// @author Ilias Deschuyter
// @date 2025-5-12

import { env } from 'node:process';
import { RealFile } from '../file.mjs';
import { Database } from '../simpledbms.mjs';

env['LC_ALL'] = 'C';

// Path name of existing db file to bulk insert into
const filePath = '/Users/vlad2305m/Downloads/team-09/src/database.db';
// Path name of JSONL file for insert
// MAKE SURE TO   LC_ALL=C sort ./src/large-data-test/sample2.jsonl -o ./src/large-data-test/sample3.jsonl -t '"' -k 6,6
const docPath = '/Users/vlad2305m/Downloads/team-09/src/large-data-test/sample3.jsonl';
// Collection name
const colName = 'simpleWiki';

const rf = new RealFile(filePath);
try {
  await rf.open();
} catch {
  await rf.create();
}
await rf.truncate(0);
await rf.sync();
const db = await Database.open(rf);

await db.createCollectionBulkFAST(docPath, colName);
console.log('Bulk insert complete!');

await db.commit(-1);
console.log('Commited!');
