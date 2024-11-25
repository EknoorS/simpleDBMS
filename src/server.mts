// @author Eknoor Singh
// @date 2024-11-18

import express from 'express';
import { fileURLToPath } from 'url';
import path from 'path';

const app = express();
const port = 3000;

/**
 *  GET REQUEST
 *
 * Render the index.html file when on the root page of the webapplication
 *
 */
app.get('/', (_req, res) => {
  res.sendFile('index.html', { root: path.join(__dirname, '../user-interface') }); // Adjust path to locate index.html
});

/**
 * GET REQUEST
 *
 * Handles API call to retrieve all the collection names
 *
 */
app.get('/api/collection-names', (_req, res) => {
  res.json('Collection-names retrievel yet to implement');
});

/**
 * GET REQUEST
 *
 * Handles API call to retrieve all documents from a specific collection
 *
 * @param collectionName the name of the collection user wants to retrieve
 */
app.get('/api/collection/:collectionName', (req, res) => {
  res.send(`Collection with name ${req.params.collectionName} retrievel yet to implement`);
});

/**
 * GET REQUEST
 *
 * Handles API call to retrieve paginated collection-documents
 *
 * @param collectionName the name of the collection user wants to retrieve
 * @param fromIndex the starting index of the documents in the collection (inlcusive)
 * @param toIndex the end index of the documents in the collection (inclusive)
 */
app.get('/api/collection/:collectionName/from/:fromIndex/to/:toIndex', (req, res) => {
  res.send(
    `Collection with name ${req.params.collectionName} from ${req.params.fromIndex} to ${req.params.fromIndex} retrievel yet to implement`,
  );
});

/**
 * GET REQUEST
 *
 * Handles API call to insert document into collection
 *
 * @param collectionName the name of the collection user wants to retrieve
 */
app.get('/api/insert/:collectionName', (req, res) => {
  res.send(`Collection with name ${req.params.collectionName} insertion yet to be implemented.`);
});

/*
app.delete('/api/delete-documents', (req, res) => {
  const { ids } = req.body;

  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Invalid or missing "ids" array' });
  }

  // TODO LOGIC TO DELETE DOCUMENTS FROM DATABASE
  
  // Respond to the client
  res.json({ message: 'Documents deleted successfully', deletedIds: ids });
});*/

/**
 * SETUP WEBPAGE BENEATH
 */

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
const __dirname = path.dirname(__filename); // get the name of the directory
app.use(express.static(path.resolve(__dirname, '../user-interface')));
app.use(express.json());
