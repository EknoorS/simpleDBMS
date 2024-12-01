// @author Eknoor Singh
// @date 2024-12-01

import express from 'express';
import type { Request, Response } from 'express';
import { fileURLToPath } from 'url';
import path from 'path';
import { Database, type Document, type Field, type Value } from './simpledbms.mjs';

const app = express();
const port = 3000;
const db: Database = new Database();

app.use(express.json());

const cityDoc1: Document = new Set([
  { name: 'id', value: 'Paris' },
  { name: 'Population', value: 1000000 },
  { name: 'Is_capital', value: true },
]);
const cityDoc2: Document = new Set([
  { name: 'id', value: 'New-York' },
  { name: 'Population', value: 1896187 },
  { name: 'Is_capital', value: false },
  { name: 'Park', value: 'Central Park' },
]);

const cityDoc3: Document = new Set([
  { name: 'id', value: '42069' },
  { name: 'Population', value: 420 },
  { name: 'Is_capital', value: true },
  { name: '1010', value: 'Yosemite' },
]);

const nummer: number = 42069;
db.createEmptyCollection('Cities').catch((error) => console.log(error));
db.createDocument(cityDoc1, 'Cities').catch((error) => console.log(error));
db.createDocument(cityDoc2, 'Cities').catch((error) => console.log(error));
db.createDocument(cityDoc3, nummer as unknown as string).catch((error) => console.log(error));
/**
 *  GET REQUEST DONE
 *
 * Render the index.html file when on the root page of the webapplication
 *
 */
app.get('/', (_req, res) => {
  res.sendFile('index.html', { root: path.join(__dirname, '../src/user-interface') }); // Adjust path to locate index.html
});

/** get collection-name
 * GET REQUEST DONE
 *
 * Handles API call to retrieve all the collection names
 *
 */
app.get('/api/collection-names', async (_req, res) => {
  try {
    const collectionNamesSet = await db.getCollectionNames(); // returns a set
    const collectionNamesArray = Array.from(collectionNamesSet); // Convert Set to Array
    res.json(collectionNamesArray); // Send as JSON array
  } catch (error) {
    console.error('Error fetching collection names:', error);
    res.status(500).json({ error: 'Failed to fetch collection names' });
  }
});

/** get docs from a collection
 * GET REQUEST DONE
 * gives to the web [Array, Array] i.e. array of arrays
 *
 * Handles API call to retrieve all documents from a specific collection
 *
 * @param collectionName the name of the collection user wants to retrieve
 */
app.get('/api/collection/:collectionName', async (req, res) => {
  try {
    const documentsSetArray = await db.getCollection(req.params.collectionName); // Assume this returns a Set
    const map1 = Array.from(documentsSetArray.documents).map((x) => Array.from(x));
    res.json(map1); // Send the transformed array of objects
  } catch (error) {
    console.error('Error fetching collection documents: ', error);
    res.status(500).json({ error: 'Failed to fetch collection documents' });
  }
});

/**
 * GET REQUEST - ON HOLD - Low priority
 *
 * Handles API call to retrieve paginated collection-documents
 *
 * @param collectionName the name of the collection user wants to retrieve
 * @param fromIndex the starting index of the documents in the collection (inlcusive)
 * @param toIndex the end index of the documents in the collection (inclusive)
 */
app.get('/api/collection/:collectionName/from/:fromIndex/to/:toIndex', (req, res) => {
  res.json(
    `Collection with name ${req.params.collectionName} from ${req.params.fromIndex} to ${req.params.fromIndex} retrievel yet to implement`,
  );
});

/** collection createn
 * GET REQUEST - USEABLE - FIRST IF STATEMENT CAUSES PROBLEM THO
 *
 * Handles API call to create new collection
 *
 * @param collectionName the name of the collection user wants to create
 */
app.get('/api/new-collection/:collectionName', async (req, res) => {
  const { collectionName } = req.params;

  // Validate the collection name (for example, prevent empty or invalid names)
  if (!collectionName || typeof collectionName !== 'string' || collectionName.trim() === '') {
    // return res.status(400).json({ error: 'Invalid collection name provided.' });
  }

  try {
    // Create an empty collection asynchronously
    await db.createEmptyCollection(collectionName);

    // Get the updated list of collection names asynchronously
    const collectionNames = await db.getCollectionNames();

    // Respond with the updated list of collection names and a success message
    res.status(201).json(Array.from(collectionNames));
  } catch (error) {
    console.error('Error creating collection: ', error);
    // Send a 500 Internal Server Error if something goes wrong
    res.status(500).json({ error: 'Failed to create collection.' });
  }
});

/** collectie toevoegen
 *
 * GET REQUEST
 *
 * Handles API call to insert document into collection
 *
 * @param collectionName the name of the collection user wants to insert in
 */
app.post('/api/insert/:collectionName', async (req: Request, res: Response) => {
  const requestBody = req.body as Array<Field>;
  const collectionName = req.params['collectionName'];

  // Create a Set to store Field objects
  const fieldSet = new Set<Field>();

  try {
    // Populate the Set with fields
    requestBody.forEach((item: Field) => {
      if (item.name && item.value !== undefined) {
        const field: Field = { name: item.name, value: item.value };
        fieldSet.add(field);
      } else {
        throw new Error('Invalid field format');
      }
    });
    // insert the document
    await db.createDocument(fieldSet, collectionName).catch((error: unknown) => {
      if (error instanceof Error) {
        res.status(400).json({ message: error.message });
      }
    });

    // send information to client
    res.status(200).json(Array.from(fieldSet));
  } catch (error) {
    res.status(400).json({ error: error });
  }
});

// field verwijderen
app.delete('/api/delete-field', (req: Request, res: Response) => {
  const body = req.body as Array<Value>;
  const documentId = body[0] as string | number;
  const collectionName = body[1] as unknown as string;
  const fieldName = body[2] as unknown as string;

  db.deleteField(collectionName, documentId, fieldName);
  // Respond to the client
  res.json('Field deleted successfully');
});

// field toevoegen
app.post('/api/add-field', async (req, res) => {
  const body = req.body as Array<Value>;
  const documentId = body[0] as number | string;
  const collectionName = body[1] as unknown as string;
  const fieldName = body[2] as unknown as string;
  const fieldValue = body[3];

  const newField: Field = { name: fieldName, value: fieldValue }; // make field
  await db.addField(collectionName, documentId, newField).catch((error: unknown) => {
    if (error instanceof Error) {
      res.status(400).json({ message: error.message });
    }
  });
  // Respond to the client
  res.json({ message: 'Field added succesfully' });
});

// delete collection
app.delete('/api/delete-collection/:collectionname', async (req, res) => {
  const collectionName = req.params['collectionname'];
  await db.deleteCollection(collectionName).catch((error: unknown) => {
    if (error instanceof Error) {
      res.status(500).json({ message: error.message });
    }
  });
  res.json({ message: `Collection ${collectionName} deleted succesfully` });
});

// delete a document
app.delete('/api/delete-documents', async (req, res) => {
  const body = req.body as Array<Value>;
  const documentId = body[0] as string | number;
  const collectionName = body[1] as unknown as string;

  await db.deleteDocument(documentId, collectionName).catch((error: unknown) => {
    if (error instanceof Error) {
      res.status(400).json({ message: error.message });
    }
  });
  // Respond to the client
  res.json({ message: 'Documents deleted successfully' });
});

/** mutate field
 *
 * PUT REQUEST
 *
 * Handles API call to change the value of a certain field within a collection document
 *
 * @param documentId the name of the documentId user wants the field to change in
 * @param collectionName the name of the collection where document is placed
 * @param fieldName the name of the field user wants to mutate in
 * @param newValue the value of the field
 */
app.post('/api/mutate-field', async (req, res) => {
  const body = req.body as Array<Value>;
  const documentId = body[0] as number | string;
  const collectionName = body[1] as unknown as string;
  const fieldName = body[2] as unknown as string;
  const newValue = body[3];

  try {
    db.changeFieldValue(collectionName, documentId, fieldName, newValue);
  } catch (error: unknown) {
    if (error instanceof Error) {
      res.status(400).json({ message: error.message });
    } else {
      res.status(400).json({ message: 'unknow error occured' });
    }
  }
  const storedValue = (await db.getField(collectionName, documentId, fieldName)).value;

  // Respond to the client
  res.json({ message: `Field ${fieldName}  changed to ${storedValue}` });
});

app.get('/api/commit', (_req, res) => {
  db.commit();
  res.json({ message: 'commit made' });
});

// get a document
app.get('/api/get-document', async (req, res) => {
  const body = req.body as Array<Value>;
  const documentId = body[0] as number | string;
  const collectionName = body[1] as unknown as string;

  const document = await db.getDocument(documentId, collectionName).catch((error: unknown) => {
    if (error instanceof Error) {
      res.status(400).json({ message: error.message });
    }
  });

  if (document instanceof Set) {
    res.json([...document]);
  } else {
    res.status(400).json({ message: 'Document is not valid' });
  }
});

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
