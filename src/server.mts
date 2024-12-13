// @author Eknoor Singh
// @date 2024-12-01

import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { fileURLToPath } from 'url';
import path from 'path';
import {
  Cursor,
  Database,
  type Field,
  type FieldBTreeKey,
  type Value,
  type Document,
  type Collection,
} from './simpledbms.mjs';
import { MockFile, RealFile, type File } from './file.mjs';
import {
  filterNonTraversable,
  filterTraversable,
  groupOnNonTraversable,
  groupOnTraversable,
  joinOnNonTraversables,
  joinOnTraversables,
  project,
  sortNonTraversable,
  sortTraversable,
} from './servermodules.mjs';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
  const __dirname = path.dirname(__filename); // get the name of the directory
  let realFile = undefined;
  if (process.argv[2] === 'test') {
    realFile = new MockFile();
  } else {
    const tempFilePath = path.join(__dirname, 'database.db');
    realFile = new RealFile(tempFilePath);
  }

  while (true) {
    await startServer(realFile).catch((error) => {
      console.log('Error running the server ', error);
    });
  }
}

type Operator = 'MAX' | 'MIN' | 'SUM' | 'COUNT';

// response of request

export type traverseResponse = {
  startValue: Value; // or the expected type, e.g., number
  collectionName: string;
  fieldName: string;
  sortOrder: boolean; // or string, depending on the application
};

export type sortBody = {
  collectionName: string;
  fieldName: string;
  ascending: boolean;
};

export type serverResponse = {
  result: undefined | Array<Array<Field>>;
  succesfull: boolean;
  message: string;
};

export type filterBody = {
  collectionName: string;
  fieldName: string;
  startValue: Value;
  endValue: Value;
};
export type joinBody = {
  collectionName1: string;
  collectionName2: string;
  fieldNames: [string, string]; // this enforces a length of two (instead of using Array<string> )
  otherFieldNameMap: undefined | Map<string, string>; // undefined when traversing on
};
export type projectBody = {
  collectionName: string;
  fieldNames: Array<string>;
};

export type groupBody = {
  colName1: string;
  groupFieldName: string;
  operatorFieldName: string;
  operator: Operator;
};

export async function startServer(databaseFile: File, wait = true): Promise<() => void> {
  let finish: () => void;
  const finishP = new Promise<void>((res, _rej) => (finish = res));
  const app = express();
  const port = 3000;

  const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
  const __dirname = path.dirname(__filename); // get the name of the directory

  /**
   * SETUP WEBPAGE BENEATH
   */
  const server = app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
  });

  app.use(express.static(path.join(__dirname, '../build/user-interface')));
  app.use(express.static(path.resolve(__dirname, 'user-interface')));
  app.use(express.json());

  if (!databaseFile.isOpen()) {
    try {
      await databaseFile.open();
    } catch {
      await databaseFile.create();
    }
  }
  const db: Database = await Database.open(databaseFile);

  /**
   *  GET REQUEST DONE
   *
   * Render the index.html file when on the root page of the webapplication
   *
   */
  app.get('/', (_req, res) => {
    res.sendFile('index.html', { root: path.join(__dirname, './user-interface') }); // Adjust path to locate index.html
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
      res.status(400).json({ error: 'Failed to fetch collection names' });
      server.close(finish)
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
    const collectionName = req.params.collectionName;

    if (!(await db.getCollectionNames()).has(collectionName)) {
      res.status(400).json({ message: 'Collectionname provided does not exist' });
      server.close(finish)
      return;
    }

    try {
      const collection: Collection | undefined = (await db.getCollection(collectionName)) as Collection; // Assume this returns a Set
      if (collection === undefined) {
        res.status(400).json({ message: 'Collection is undefined' });
        server.close(finish)
        return;
      }

      // convert collection of Set<Map<string, value>> to array<<Array<fields>>
      const documents = [];
      for (const element of collection.documents) {
        const doc = documentToArrayFields(element);
        documents.push(doc);
      }

      res.json(documents); // Send the transformed array of objects
    } catch (error) {
      console.error('Error fetching collection documents: ', error);
      res.status(500).json({ message: 'Failed to fetch collection documents' });
      server.close(finish)
    }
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

    // Create an empty collection asynchronously
    try {
      await db.createEmptyCollection(collectionName);
      // Get the updated list of collection names asynchronously
      const collectionNames = await db.getCollectionNames();
      // Respond with the updated list of collection names and a success message
      res.status(201).json(Array.from(collectionNames));
    } catch (error) {
      res.status(400).json({ message: error });
      server.close(finish)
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
    const fieldMap = new Map<string, Value>();

    // Validate and populate the Set with fields
    for (const item of requestBody) {
      if (item.name !== undefined && item.value !== undefined) {
        fieldMap.set(item.name, item.value);
      } else {
        res.status(400).json({ message: 'Invalid Field format' });
        server.close(finish)
        return; // Exit the app.post function
      }
    }
    if (!(await db.getCollectionNames()).has(collectionName)) {
      res.status(400).json({ message: 'Collectionname provided does not exist' });
      server.close(finish)
      return;
    }

    if (fieldMap.has('id')) {
      // insert the document
      try {
        await db.createDocument(fieldMap, collectionName);
        const insertedDocument = await db.getDocument(fieldMap.get('id')!, collectionName);
        const result = documentToArrayFields(insertedDocument!);
        res.status(200).json(result);
      } catch (error) {
        res.status(500).json({ message: error });
        server.close(finish)
        return
      }
      return;
    } else {
      res.status(400).json({ message: 'Please provide an id for the document' });
      server.close(finish)
      return;
    }
  });

  // field verwijderen
  app.delete('/api/delete-field', async (req: Request, res: Response) => {
    const body = req.body as Array<Value>;
    const documentId = body[0] as string | number;
    const collectionName = body[1] as unknown as string;
    const fieldName = body[2] as unknown as string;

    await db.deleteField(collectionName, documentId, fieldName);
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

    try {
      await db.addField(collectionName, documentId, newField);
      // Respond to the client
      res.json({ message: 'Field added succesfully' });
    } catch (error) {
      res.status(400).json({ message: error });
      server.close(finish)
    }
  });

  // delete collection
  app.delete('/api/delete-collection/:collectionname', async (req, res) => {
    const collectionName = req.params['collectionname'];
    try {
      await db.deleteCollection(collectionName);
      res.json({ message: `Collection ${collectionName} deleted succesfully` });
    } catch (error) {
      res.status(400).json({ message: error });
      server.close(finish)
      return
    }
  });

  // delete a document
  app.delete('/api/delete-documents', async (req, res) => {
    const body = req.body as Array<Value>;
    const documentId = body[0] as string | number;
    const collectionName = body[1] as unknown as string;

    try {
      await db.deleteDocument(documentId, collectionName);
      // Respond to the client
      res.json({ message: 'Documents deleted successfully' });
    } catch (error) {
      res.status(400).json({ message: error });
      server.close(finish)
      return
    }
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

    // dit zal aangepast moeten worden bij de nieuwe versie van de api
    try {
      await db.changeFieldValue(collectionName, documentId, fieldName, newValue);
      const storedValue = await db.getField(collectionName, documentId, fieldName);
      if (storedValue !== undefined)
        res.json({ message: `Field ${storedValue.name}  changed to ${storedValue.value}` });
      else
        res
          .status(400)
          .json({ message: `field retrieved ${storedValue} from database after changing the value to ${newValue}` });
        server.close(finish)
    } catch (error) {
      res.status(400).json({ message: error });
      server.close(finish)
    }
    return;
  });

  app.get('/api/commit', async (_req, res) => {
    await db.commit();
    res.json({ message: 'commit made' });
  });

  app.post('/api/get-document', async (req, res) => {
    const body = req.body as Array<Value>;
    const documentId = body[0] as number | string;
    const collectionName = body[1] as unknown as string;

    try {
      const document = await db.getDocument(documentId, collectionName);
      if (document) {
        res.json(documentToArrayFields(document));
        return;
      } else {
        res.status(400).json({ message: 'Document is invalid' });
        server.close(finish)

      }
    } catch (error) {
      res.status(400).json({ message: error });
      server.close(finish)
    }
  });

  let globalCursor: Cursor | undefined = undefined; //global?
  app.post('/api/traverse/start', async (req, res) => {
    const body = req.body as traverseBody;
    const startValue = body.startValue;
    const collectionName = body.collectionName;
    const fieldName = body.fieldName;
    const sortOrder = body.sortOrder;

    const btreeKey: FieldBTreeKey = { value: startValue, id: sortOrder ? false : '\uFFFF' };
    globalCursor = await db.createCursor(collectionName, fieldName, btreeKey, undefined, sortOrder);
    const document = await globalCursor.retrieveDocument();
    if (document) {
      res.json(documentToArrayFields(document));
      return;
    } else {
      res.status(400).json({ message: 'Document is invalid' });
      server.close(finish)

    }
  });
  app.get('/api/traverse/next', async (_req, res) => {
    if (globalCursor !== undefined) {
      await globalCursor.advanceCursor();
      if (!globalCursor.isDoneTraversing()) {
        const result = await globalCursor.retrieveDocument();

        if (result) {
          res.json({ document: documentToArrayFields(result), message: 'There is a next' });
          return;
        } else {
          res.status(400).json({ message: 'Document is invalid' });
          server.close(finish)

          return;
        }
      } else {
        res.json({ document: undefined, message: 'Done traversing' });
        return;
      }
    } else {
      res.status(400).json({ message: 'cursor not initialised' });
      server.close(finish)

      return;
    }
  });

  app.post('/api/sort', async (req, res) => {
    const body = req.body as sortBody;
    const collectionName: string = body.collectionName;
    const fieldName: string = body.fieldName;
    const ascending: boolean = body.ascending;

    let result: undefined | Array<Array<Field>> = undefined;
    try {
      if (fieldName.startsWith('_')) {
        result = (await sortNonTraversable(db, collectionName, fieldName, ascending)).map((x) =>
          documentToArrayFields(x),
        );
      } else {
        result = (await sortTraversable(db, collectionName, fieldName, ascending)).map((x) => documentToArrayFields(x));
      }
      res.json({ result: result, succesfull: true, message: 'sorted succesfull' } as serverResponse);
    } catch (error) {
      res.status(400).json({ result: undefined, succesfull: false, message: error } as serverResponse);
      server.close(finish)

    }
  });

  app.post('/api/filter', async (req, res) => {
    const body = req.body as filterBody;
    const collectionName: string = body.collectionName;
    const fieldName: string = body.fieldName;
    const startValue: Value = body.startValue;
    const endValue: Value = body.endValue;

    let result: undefined | Array<Array<Field>> = undefined;
    try {
      if (fieldName.startsWith('_')) {
        result = (await filterNonTraversable(db, collectionName, fieldName, startValue, endValue)).map((x) =>
          documentToArrayFields(x),
        );
      } else {
        result = (await filterTraversable(db, collectionName, fieldName, startValue, endValue)).map((x) =>
          documentToArrayFields(x),
        );
      }
      res.json({ result: result, succesfull: true, message: 'filtered succesfull' } as serverResponse);
    } catch (error) {
      res.status(500).json({ result: undefined, succesfull: false, message: error } as serverResponse);
      server.close(finish)

    }
  });

  app.post('/api/join', async (req, res) => {
    const body = req.body as joinBody;
    const collectionName1: string = body.collectionName1;
    const collectionName2: string = body.collectionName2;
    const fieldNames: [string, string] = body.fieldNames;
    const otherFieldNameMap: undefined | Map<string, string> = body.otherFieldNameMap;
    let result: undefined | Array<Array<Field>> = undefined;
    try {
      if (fieldNames[0].startsWith('_') || fieldNames[1].startsWith('_')) {
        const collection = await joinOnNonTraversables(
          db,
          collectionName1,
          collectionName2,
          new Map([[fieldNames[1], fieldNames[0]]]),
        );
        const documentsSet = collection.documents;
        result = Array.from(documentsSet).map((x) => documentToArrayFields(x));
      } else {
        const collection: Collection = await joinOnTraversables(
          db,
          collectionName1,
          collectionName2,
          fieldNames[0],
          fieldNames[1],
          otherFieldNameMap ? otherFieldNameMap : new Map<string, string>(),
        );

        const documentsSet = collection.documents;
        result = Array.from(documentsSet).map((x) => documentToArrayFields(x));
      }

      if (result) {
        res.json({ result: result, succesfull: true, message: 'joined succesfull' } as serverResponse);
      } else {
        res.status(500).json({
          result: result,
          succesfull: false,
          message: 'result is undefined, internal server error occured',
        } as serverResponse);
        server.close(finish)

      }
      return;
    } catch (error) {
      res.status(400).json({ result: undefined, succesfull: false, message: error } as serverResponse);
      server.close(finish)

    }
  });

  app.post('/api/project', async (req, res) => {
    const body = req.body as projectBody;
    const collectionName = body.collectionName;
    const fieldNames = body.fieldNames;

    const collectionNamesDB = await db.getCollectionNames();
    if (!collectionNamesDB.has(collectionName)) {
      res.status(400).json({
        result: undefined,
        succesfull: false,
        message: `Collection ${collectionName} does not exist `,
      } as serverResponse);
      server.close(finish)
      return;
    }

    try {
      const collection = await db.getCollection(collectionName);
      if (!collection) {
        res
          .status(400)
          .json({ result: undefined, succesfull: false, message: 'collection not found' } as serverResponse);
        server.close(finish)
        return;
      }
      const projectedCollection = project(collection, new Set(fieldNames));
      const result = Array.from(projectedCollection.documents).map((x) => documentToArrayFields(x));
      res.json({ result: result, succesfull: true, message: 'collection not found' } as serverResponse);
    } catch (error) {
      res.status(500).json({ result: undefined, succesfull: false, message: error } as serverResponse);
      server.close(finish)
    }
  });

  app.post('/api/group', async (req, res) => {
    const body: groupBody = req.body as groupBody;
    const colName1 = body.colName1;
    const groupFieldName = body.groupFieldName;
    const operatorFieldName = body.operatorFieldName;
    const operator = body.operator;

    const collectionNamesDB = await db.getCollectionNames();
    if (!collectionNamesDB.has(colName1)) {
      res.status(400).json({
        result: undefined,
        succesfull: false,
        message: `Collection ${colName1} does not exist `,
      } as serverResponse);
      server.close(finish)
      return;
    }

    try {
      let result = undefined;
      if (groupFieldName.startsWith('_')) {
        const docArray = await groupOnNonTraversable(db, colName1, groupFieldName, operatorFieldName, operator);
        result = Array.from(docArray).map((x) => documentToArrayFields(x));
      } else {
        const docArray = await groupOnTraversable(db, colName1, groupFieldName, operatorFieldName, operator);
        result = Array.from(docArray).map((x) => documentToArrayFields(x));
      }

      if (result) {
        res.json({ result: result, succesfull: true, message: 'joined succesfull' } as serverResponse);
      } else {
        res.status(500).json({
          result: result,
          succesfull: false,
          message: 'result is undefined, internal server error occured',
        } as serverResponse);
        server.close(finish)

      }
    } catch (error) {
      res.status(500).json({ result: undefined, succesfull: false, message: error } as serverResponse);
      server.close(finish)

    }
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('CLOSING SERVER BECAUSE AN ERROR OCCURRED:', err.message);

    // Optionally send an error response to the client
    res.status(500).json({ error: 'An internal server error occurred' });
    // Gracefully close the server
    server.close(() => {
      console.log('Server has been closed');
      finish();
    });
  });

  // Cleanup logic
  const cleanup = async () => {
    console.log('Cleaning up...');
    if (databaseFile) {
      try {
        await databaseFile.close();
        console.log('File closed');
      } catch (err) {
        console.error('Error closing file:', err);
      }
    }
    server.close(() => {
      console.log('Server closed');
      process.exit(0); // Exit the process
    });
  };

  // Cleanup logic
  process.on('SIGINT', () => {
    cleanup().catch((err) => {
      console.error('Error during cleanup:', err);
      process.exit(1); // Exit with error code
    });
  });

  process.on('SIGTERM', () => {
    cleanup().catch((err) => {
      console.error('Error during cleanup:', err);
      process.exit(1);
    });
  });

  if (wait) {
    await finishP;
  }
  return () => server.close(finish);
}

function documentToArrayFields(document: Document): Array<Field> {
  // get all field names
  const fieldNames = Array.from(document.keys());
  // make result
  const result: Field[] = [];
  // get all fieldnames and their corresponding value and push it in result
  for (const fieldname of fieldNames) {
    const newField: Field = { name: fieldname, value: document.get(fieldname)! };
    result.push(newField);
  }
  return result;
}
