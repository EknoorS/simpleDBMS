import path from 'path';
import { RealFile } from './file.mjs';
import { startServer } from './server.mjs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
const __dirname = path.dirname(__filename); // get the name of the directory
const tempFilePath = path.join(__dirname, 'database.test');
const realFile = new RealFile(tempFilePath);

await startServer(realFile).catch((error) => {
  console.log('Error while trying to start server in server.ts: ', error);
});
