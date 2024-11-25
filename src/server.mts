// @author Eknoor Singh
// @date 2024-11-18

import express from 'express';
import { fileURLToPath } from 'url';
import path from 'path';
import { Database, Document, Field} from './simpledbms.mjs';

const app = express();
const port = 3000;
const db : Database = new Database();
/**
 *  GET REQUEST
 *
 * Render the index.html file when on the root page of the webapplication
 *
 */
app.get('/', (_req, res) => {
  res.sendFile('index.html', { root: path.join(__dirname, '../src/user-interface') }); // Adjust path to locate index.html
});

/**
 * GET REQUEST
 *
 * Handles API call to retrieve all the collection names
 *
 */
app.get('/api/collection-names', (_req, res) => {
  res.json('whatd');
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
 * @param collectionName the name of the collection user wants to insert in
 *
app.get('/api/insert/:collectionName', (req, res) => {
  const requestBody = req.body;
  const collectionName = req.params.collectionName;

  // Ensure requestBody is an array of fields
  if (!Array.isArray(requestBody)) {
    return res.status(400).json({ error: 'Request body must be an array of fields' });
  }

  // Create a Set to store Field objects
  const fieldSet = new Set<Field>();

  try {
    // Populate the Set with fields
    requestBody.forEach((item) => {
      if (item.name && item.value !== undefined) {
        const field: Field = { name: item.name, value: item.value };
        fieldSet.add(field);
      } else {
        throw new Error('Invalid field format');
      }
    });
    // insert the document 
    db.createDocument(fieldSet, collectionName);
    // send information to client
    res.status(200).json({
      message: 'Fields added to the set successfully',
      fields: Array.from(fieldSet), // Convert Set to Array for response
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});*/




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
  console.log(`Server running on http://localhost:${port}`);
});
const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
const __dirname = path.dirname(__filename); // get the name of the directory

app.use(express.static(path.join(__dirname, '../build/user-interface')));
app.use(express.static(path.resolve(__dirname, 'user-interface')));
app.use(express.json());
