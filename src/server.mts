// @author Eknoor Singh, Ward Van Nuffelen
// @date 2024-3-13

import express from 'express';
import { engine } from 'express-handlebars';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { fileURLToPath } from 'url';
import path from 'path';
import cookieParser from 'cookie-parser';
import {
  Cursor,
  Database,
  type Field,
  type FieldBTreeKey,
  type Value,
  type Document,
  type Collection,
  RECOVERABLE_ERROR_KEYWORD,
} from './simpledbms.mjs';
import { RealFile, type File } from './file.mjs';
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
} from './servermodules/dataprocessing.mjs';
import { createAuthRoutes, SECRET, getAuthsFromCookie } from './routes/auth.mjs';
import type {
  collectionsNamesResponse,
  errorResponse,
  collectionResponse,
  newCollectionResponse,
  insertResponse,
  deleteFieldRequest,
  deleteFieldResponse,
  addFieldRequest,
  addFieldResponse,
  deleteCollectionResponse,
  deleteDocumentRequest,
  deleteDocuementResponse,
  mutateFieldRequest,
  mutateFieldResponse,
  renameCollectionRequest,
  renameCollectionResponse,
  commitResponse,
  getDocumentRequest,
  getDocumentResponse,
  traverseRequest,
  traverseStartResponse,
  traverseNextResponse,
  searchRequest,
  serverResponse,
  sortRequest,
  filterRequest,
  joinRequest,
  projectRequest,
  groupRequest,
} from './servermodules/server-request-responses.mjs';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
  const __dirname = path.dirname(__filename); // get the name of the directory
  const tempFilePath = path.join(__dirname, 'database.db');
  const realFile = new RealFile(tempFilePath);

  while (true) {
    const promise = await startServer(realFile).catch((error) => {
      console.log('Error running the server ', error);
    });

    if (promise) {
      await promise[1];
    }
  }
}

export type Operator = 'MAX' | 'MIN' | 'SUM' | 'COUNT';

export type traverseRequest = {
  startValue: Value; // or the expected type, e.g., number
  collectionName: string;
  fieldName: string;
  sortOrder: boolean; // or string, depending on the application
};

export type searchRequest = {
  collectionName: string;
  query: string;
};

export type sortRequest = {
  collectionName: string;
  fieldName: string;
  ascending: boolean;
};
export type serverResponse = {
  result: undefined | Array<Array<Field>>;
  succesful: boolean;
  message: string;
};
export type filterRequest = {
  collectionName: string;
  fieldName: string;
  startValue: Value;
  endValue: Value;
};
export type joinRequest = {
  collectionName1: string;
  collectionName2: string;
  fieldNames: [string, string]; // this enforces a length of two (instead of using Array<string> )
  otherFieldNameMap: undefined | Map<string, string>; // undefined when traversing on
};
export type projectRequest = {
  collectionName: string;
  fieldNames: Array<string>;
};
export type groupRequest = {
  colName1: string;
  groupFieldName: string;
  operatorFieldName: string;
  operator: Operator;
};
export type deleteFieldRequest = {
  documentId: string | number;
  collectionName: string;
  fieldName: string;
};
export type addFieldRequest = {
  documentId: string | number;
  collectionName: string;
  fieldName: string;
  fieldValue: Value;
};
export type deleteDocumentRequest = {
  documentId: string | number;
  collectionName: string;
};
export type mutateFieldRequest = {
  documentId: string | number;
  collectionName: string;
  fieldName: string;
  newValue: Value;
};
export type getDocumentRequest = {
  documentId: number | string;
  collectionName: string;
};
export type renameCollectionRequest = {
  oldName: string;
  newName: string;
};

export type loginRequest = {
  username: string;
  password: string;
};

export type createCollectionRequest = {
  fields: Array<Field>;
};
export type startTransactionRequest = {
  collectionNames: Array<string>;
};
type response = {
  succesful: boolean;
  message: string;
};
export type renameCollectionResponse = response & { result: string };
export type errorResponse = response & { result: undefined };
export type collectionsNamesResponse = response & { result: string[] };
export type newCollectionResponse = response & { result: string[] };
export type insertResponse = response & { result: Field[] };
export type addFieldResponse = response & { result: Field };
export type deleteFieldResponse = response & { result: undefined };
export type deleteCollectionResponse = response & { result: undefined };
export type deleteDocuementResponse = response & { result: undefined };
export type mutateFieldResponse = response & { result: Field };
export type commitResponse = response & { result: undefined };
export type getDocumentResponse = response & { result: Field[] };
export type traverseStartResponse = response & { result: Field[]; done: boolean };
export type traverseNextResponse = response & { result: Field[] | undefined; done: boolean };
export type collectionResponse = response & { result: Field[][] };
export type loginResponse = response;

export type cookie = { token: string };
export type auths = { write: boolean; read: boolean; admin: boolean };
export type user = { username: string; passwordHash: string; auths: auths };
export type tokenPayload = { username: string; auths: auths };
export type startTransactionResponse = response & { result?: number };

export async function startServer(
  databaseFile: File,
  wait = true,
  silent = false,
): Promise<[() => void, Promise<void>]> {
  let finish: () => void;
  const finishP = new Promise<void>((res, _rej) => (finish = res));
  const app = express();
  const port = 3000;

  const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
  const __dirname = path.dirname(__filename); // get the name of the directory

  const RECOVERABLE_ERROR_KEYWORD = '{recoverable}';

  /**
   * SETUP WEBPAGE BENEATH
   */
  const server = app.listen(port, () => {
    if (!silent) console.log(`Server running on http://localhost:${port}`);
  });





  const authenticateUser = (req: Request, res: Response, next: NextFunction): void => {
    const token: string | undefined = req.cookies?.['token'] as string; // Ensure type safety

    if (!token) {
      res.locals['user'] = null; // No user authenticated
      return next();
    }

    try {
      const decoded = jwt.verify(token, SECRET); // Verify and decode JWT

      res.locals['user'] = decoded; // Make user available in Handlebars
    } catch (err) {
      console.log(err);
      res.locals['user'] = null; // Invalid token
    }

    next();
  };

  app.use(express.json({ limit: '50mb' }));
  app.use(express.static(path.join(__dirname, '../build/user-interface')));
  app.use(express.static(path.resolve(__dirname, 'user-interface')));
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(authenticateUser);
  // Set Handlebars as the view engine
  app.engine(
    'hbs',
    engine({
      extname: '.hbs',
      layoutsDir: path.join(__dirname, 'user-interface/views', 'layouts'),
      defaultLayout: 'main', // This is the base template
      partialsDir: path.join(__dirname, 'user-interface/views/partials'),
    }) as unknown as (path: string, options: object, callback: (e: Error | null, rendered?: string) => void) => void, // It is actually ok, just type mistake in the library
  );
  app.set('view engine', 'hbs');
  app.set('views', 'src/user-interface/views/'); // Ensure views are found
  app.set('views', path.join(__dirname, 'user-interface/views'));

  if (!databaseFile.isOpen()) {
    try {
      await databaseFile.open();
    } catch {
      await databaseFile.create();
    }
  }
  const db: Database = await Database.open(databaseFile);

  app.use(createAuthRoutes(db));

  /**
   *  GET REQUEST DONE
   *
   * Render the index.html file when on the root page of the webapplication
   *
   */
  app.get('/', (_req, res) => {
    res.sendFile('index.html', { root: path.join(__dirname, './user-interface') }); // Adjust path to locate index.html
  });

  /** start transaction
   * POST REQUEST DONE
   *
   * Handles API call to start a transaction
   *
   */
  app.post('/api/start-transaction', async (req, res) => {
    const body = req.body as startTransactionRequest;
    const collectionNames: Array<string> = body.collectionNames;
    try {
      const transactionID: number | undefined = await db.startTransaction(new Set(collectionNames)); // returns an ID
      res.json({
        result: transactionID,
        succesful: true,
        message: 'transaction started and ID sent to front succesfuly',
      } as startTransactionResponse);
    } catch (err) {
      const error = err as Error;
      res.status(400).json({ result: undefined, succesful: false, message: error.message } as errorResponse);
      if (
        !(
          error.message.includes('Collection') &&
          (error.message.includes('does not exist') ||
            error.message.includes('is already in use by another transaction'))
        )
      )
        server.close(finish);
    }
  });

    res.render('homepage', { title: 'Documents Viewer' });
  });

  app.get('/login', (_req, res) => {
    res.render('login', { title: 'Login Page' });
  });
  app.get('/register', (_req, res) => {
    res.render('register', { title: 'Register Page' });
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
      res.json({
        result: collectionNamesArray,
        succesful: true,
        message: 'collection-names retrieved and sent to front succesfuly',
      } as collectionsNamesResponse); // Send as JSON array
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  /** get collection-name
   * GET REQUEST DONE
   *
   * Handles API call to retrieve all the collection access
   *
   */
  app.get('/api/collection-access/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    try {
      const collectionNamesSet = await db.getCollectionAccess(parsedID); // returns a set
      const collectionNamesArray = Array.from(collectionNamesSet); // Convert Set to Array
      res.json({
        result: collectionNamesArray,
        succesful: true,
        message: 'collection-names retrieved and sent to front succesfuly',
      } as collectionsNamesResponse); // Send as JSON array
    } catch (err) {
      const error = err as Error;
      res.status(400).json({ result: undefined, succesful: false, message: error.message } as errorResponse);
      server.close(finish);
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
  app.get('/api/collection/:transactionID/:collectionName', async (req, res) => {
    const { collectionName, transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    if (!(await db.getCollectionNames()).has(collectionName)) {
      const response: errorResponse = {
        result: undefined,
        succesful: false,
        message: `Collection "${collectionName}" does not exist`,
      };
      res.status(400).json(response);
      return;
    }
    if (!(await db.getCollectionAccess(parsedID)).has(collectionName)) {
      const response: errorResponse = {
        result: undefined,
        succesful: false,
        message: `No access to collection "${collectionName}"`,
      };
      res.status(400).json(response);
      return;
    }
    try {
      const userAuths = getAuthsFromCookie(req);
      const collection: Collection | undefined = (await db.getCollection(
        collectionName,
        parsedID,
        userAuths,
      )) as Collection; // Assume this returns a Set
      if (collection === undefined) {
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: 'An internal server error occured whilst retrieving the existing collection in the database.',
        };
        res.status(500).json(response);
        return;
      }
      // convert collection of Set<Map<string, value>> to array<<Array<fields>>
      const documents = [];
      for (const element of collection.documents) {
        const doc = documentToArrayFields(element);
        documents.push(doc);
      }
      const response: collectionResponse = {
        result: documents,
        succesful: true,
        message: `Documents for collection ${collection.name} retrieved succesfully`,
      };
      res.json(response); // Send the transformed array of objects
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  /** collection createn
   * GET REQUEST - USEABLE - FIRST IF STATEMENT CAUSES PROBLEM THO
   *
   * Handles API call to create new collection
   *
   * @param collectionName the name of the collection user wants to create
   */
  app.get('/api/new-collection/:transactionID/:collectionName', async (req, res) => {
    const { collectionName, transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    // Create an empty collection asynchronously
    try {
      const userAuths = getAuthsFromCookie(req);
      await db.createEmptyCollection(collectionName, parsedID, userAuths);
      // Get the updated list of collection names asynchronously
      const collectionNames = await db.getCollectionAccess(parsedID);
      // Respond with the updated list of collection names and a success message
      const response: newCollectionResponse = {
        result: Array.from(collectionNames),
        succesful: true,
        message: 'Empty collection created!',
      };
      res.status(201).json(response);
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  /** document toevoegen
   *
   * GET REQUEST
   *
   * Handles API call to insert document into collection
   *
   * @param collectionName the name of the collection user wants to insert in
   */
  app.post('/api/insert/:transactionID/:collectionName', async (req: Request, res: Response) => {
    try {
      const userAuths = getAuthsFromCookie(req);

      const body = req.body as createCollectionRequest;
      const fields = body.fields;
      const { collectionName, transactionID } = req.params;
      const parsedID = parseInt(transactionID);
      if (isNaN(parsedID)) {
        res.status(400).json({ error: 'Invalid transaction ID' });
        return;
      }

      // Create a Set to store Field objects
      const fieldMap = new Map<string, Value>();

      // Validate and populate the Set with fields
      for (const item of fields) {
        if (item.name !== undefined && item.value !== undefined) {
          if (fieldMap.has(item.name)) {
            const response: errorResponse = {
              result: undefined,
              succesful: false,
              message: `Field ${item.name} was provided more than once in the document!`,
            };
            res.status(400).json(response);
            return;
          }
          fieldMap.set(item.name, item.value);
        } else {
          const response: errorResponse = {
            result: undefined,
            succesful: false,
            message: `Invalid field format: {${item.name},${item.value}}`,
          };
          res.status(400).json(response);
          return; // Exit the app.post function
        }
      }

      if (fieldMap.has('id')) {
        // insert the document
        try {
          await db.createDocument(fieldMap, collectionName, parsedID, userAuths);
          const insertedDocument = await db.getDocument(fieldMap.get('id')!, collectionName, parsedID, userAuths);
          const result = documentToArrayFields(insertedDocument!);
          const response: insertResponse = { result: result, succesful: true, message: 'Document Created!' };
          res.status(200).json(response);
        } catch (err) {
          handleAPIError(res, err as Error);
          return;
        }
        return;
      } else {
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: 'Provide an id for the document',
        };
        res.status(400).json(response);
        return; // Exit the app.post function
      }
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  app.delete('/api/delete-field/:transactionID', async (req: Request, res: Response) => {
    try {
      const userAuths = getAuthsFromCookie(req);
      const body = req.body as deleteFieldRequest;
      const documentId = body.documentId;
      const collectionName = body.collectionName as unknown as string;
      const fieldName = body.fieldName as unknown as string;
      const { transactionID } = req.params;
      const parsedID = parseInt(transactionID);

      await db.deleteField(collectionName, documentId, fieldName, parsedID, userAuths);
      // Respond to the client
      const response: deleteFieldResponse = { result: undefined, succesful: true, message: 'field deleted succesfuly' };
      res.json(response);
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  // field toevoegen
  app.post('/api/add-field/:transactionID', async (req, res) => {
    const body = req.body as addFieldRequest;
    const documentId = body.documentId;
    const collectionName = body.collectionName;
    const fieldName = body.fieldName;
    const fieldValue = body.fieldValue;
    const newField: Field = { name: fieldName, value: fieldValue }; // make field

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    try {
      const userAuths = getAuthsFromCookie(req);
      await db.addField(collectionName, documentId, newField, parsedID, userAuths);
      // Respond to the client
      const response: addFieldResponse = { result: newField, succesful: true, message: 'Field added succesfuly' };
      res.status(200).json(response);
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  // delete collection
  app.delete('/api/delete-collection/:transactionID/:collectionName', async (req: Request, res) => {
    const { transactionID, collectionName } = req.params;
    const parsedID = parseInt(transactionID);
    try {
      const userAuths = getAuthsFromCookie(req);
      await db.deleteCollection(collectionName, parsedID, userAuths);
      const response: deleteCollectionResponse = {
        result: undefined,
        succesful: true,
        message: `Collection ${collectionName} deleted succesfuly`,
      };
      res.status(200).json(response);
    } catch (err) {
      handleAPIError(res, err as Error);
      return;
    }
  });

  // delete a document
  app.delete('/api/delete-documents/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    const body = req.body as deleteDocumentRequest;
    const documentId = body.documentId;
    const collectionName = body.collectionName;
    try {
      const userAuths = getAuthsFromCookie(req);
      await db.deleteDocument(documentId, collectionName, parsedID, userAuths);
      // Respond to the client
      const response: deleteDocuementResponse = {
        result: undefined,
        succesful: true,
        message: `Document deleted succesfuly`,
      };
      res.status(200).json(response);
    } catch (err) {
      handleAPIError(res, err as Error);
      return;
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
  app.post('/api/mutate-field/:transactionID', async (req, res) => {
    const body = req.body as mutateFieldRequest;
    const documentId = body.documentId;
    const collectionName = body.collectionName;
    const fieldName = body.fieldName;
    const newValue = body.newValue;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    // dit zal aangepast moeten worden bij de nieuwe versie van de api
    try {
      const userAuths = getAuthsFromCookie(req);
      await db.changeFieldValue(collectionName, documentId, fieldName, newValue, parsedID, userAuths);
      const storedValue = await db.getField(collectionName, documentId, fieldName, parsedID, userAuths);
      if (storedValue !== undefined) {
        const response: mutateFieldResponse = {
          result: storedValue,
          succesful: true,
          message: `Field ${storedValue.name}  changed to ${storedValue.value}`,
        };
        res.status(200).json(response);
      } else {
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: `field retrieved ${storedValue} from database after changing the value to ${newValue}`,
        };
        res.status(400).json(response);
      }
    } catch (err) {
      handleAPIError(res, err as Error);
    }
    return;
  });

  app.post('/api/rename/collection/:transactionID', async (req, res) => {
    const body = req.body as renameCollectionRequest;
    const oldName = body.oldName;
    const newName = body.newName;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    try {
      const userAuths = getAuthsFromCookie(req);
      await db.renameCollection(oldName, newName, parsedID, userAuths);
      const storedCollection = await db.getCollection(newName, parsedID, userAuths);

      if (storedCollection) {
        const storedName = storedCollection.name;
        const response: renameCollectionResponse = {
          result: storedName,
          message: `Collection succesfully renamed from ${oldName} to ${storedName} `,
          succesful: true,
        };
        res.json(response);
        return;
      } else {
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: 'An internal server error occured whilst changing the name of your collection',
        };
        res.status(500).json(response);
      }
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  app.get('/api/commit/:transactionID', async (req: Request, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    try {
      await db.commit(parsedID);
      const response: commitResponse = { result: undefined, succesful: true, message: `Commit made!` };
      res.status(200).json(response);
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  app.post('/api/get-document/:transactionID', async (req, res) => {
    const body = req.body as getDocumentRequest;
    const documentId = body.documentId;
    const collectionName = body.collectionName;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    try {
      const userAuths = getAuthsFromCookie(req);
      const document = await db.getDocument(documentId, collectionName, parsedID, userAuths);
      if (document) {
        const response: getDocumentResponse = {
          result: documentToArrayFields(document),
          succesful: true,
          message: `Document retrieved succesfully`,
        };
        res.status(200).json(response);
        return;
      } else {
        // treed op als btreeKEY undefined terug geeft (kan niet getest worden want ik kan dit niet simuleren)
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: `An internal server error occured whilst finding your documemt in the collection ${collectionName}`,
        };
        res.status(400).json(response);
      }
    } catch (err) {
      // treedt op als docID of collectionName invalid is.

      handleAPIError(res, err as Error);
    }
  });

  let globalCursor: Cursor | undefined = undefined; //global?
  app.post('/api/traverse/start/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    const body = req.body as traverseRequest;
    const startValue = body.startValue;
    const collectionName = body.collectionName;
    const fieldName = body.fieldName;
    const sortOrder = body.sortOrder;

    const btreeKey: FieldBTreeKey | undefined = startValue
      ? { value: startValue, id: sortOrder ? false : '\uFFFF' }
      : undefined;
    try {
      const userAuths = getAuthsFromCookie(req);
      globalCursor = await db.createCursor(
        collectionName,
        fieldName,
        btreeKey,
        undefined,
        sortOrder,
        undefined,
        parsedID,
        userAuths,
      );
      const document = await globalCursor.retrieveDocument(parsedID);
      if (document) {
        const response: traverseStartResponse = {
          result: documentToArrayFields(document),
          succesful: true,
          done: false,
          message: 'First document retrieved!',
        };
        res.json(response);
        return;
      } else {
        // valt niet te testen want btree moet falen eerst
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: 'Internal Server Error occured while trying to find the first document',
        };
        res.status(500).json(response);
      }
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  app.get('/api/traverse/next/:transactionID', async (req: Request, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    if (globalCursor !== undefined) {
      await globalCursor.advanceCursor(parsedID);

      if (!(await globalCursor.isDoneTraversing(parsedID))) {
        const temp = await globalCursor.retrieveDocument(parsedID);

        if (temp) {
          const result = documentToArrayFields(temp);
          const response: traverseNextResponse = {
            result: result,
            done: false,
            succesful: true,
            message: 'There is a next!',
          };
          res.json(response);
          return;
        } else {
          // executes if btree fails so i cannot test this
          const response: errorResponse = {
            result: undefined,
            succesful: false,
            message: 'The next document was not found correctly due to a fault in the server',
          };
          res.status(500).json(response);
          return;
        }
      } else {
        const response: traverseNextResponse = {
          result: undefined,
          done: true,
          succesful: true,
          message: 'Done traversing',
        };
        globalCursor = undefined;
        res.json(response);
        return;
      }
    } else {
      const response: errorResponse = { result: undefined, succesful: false, message: 'Cursor not initialised' };
      res.status(400).json(response);
      return;
    }
  });

  app.post('/api/search/:transactionID', async (req, res) => {
    const body = req.body as searchRequest;
    const collectionName: string = body.collectionName;
    const query: string = body.query;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    let result: Array<Array<Field>> = [];
    try {
      result = (await db.search(collectionName, query, parsedID)).map(documentToArrayFields);
      res.json({ result: result, succesful: true, message: 'searched succesfully' } as serverResponse);
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/sort/:transactionID', async (req, res) => {
    const body = req.body as sortRequest;
    const collectionName: string = body.collectionName;
    const fieldName: string = body.fieldName;
    const ascending: boolean = body.ascending;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    let result: undefined | Array<Array<Field>> = undefined;
    try {
      if (fieldName.startsWith('_')) {
        result = (await sortNonTraversable(db, collectionName, fieldName, ascending, parsedID)).map((x) =>
          documentToArrayFields(x),
        );
      } else {
        result = (await sortTraversable(db, collectionName, fieldName, ascending, parsedID)).map((x) =>
          documentToArrayFields(x),
        );
      }
      res.json({ result: result, succesful: true, message: 'sorted succesfully' } as serverResponse);
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  app.post('/api/filter/:transactionID', async (req, res) => {
    const body = req.body as filterRequest;
    const collectionName: string = body.collectionName;
    const fieldName: string = body.fieldName;
    const startValue: Value = body.startValue;
    const endValue: Value = body.endValue;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    let result: undefined | Array<Array<Field>> = undefined;
    try {
      if (fieldName.startsWith('_')) {
        result = (await filterNonTraversable(db, collectionName, fieldName, startValue, endValue, parsedID)).map((x) =>
          documentToArrayFields(x),
        );
      } else {
        result = (await filterTraversable(db, collectionName, fieldName, startValue, endValue, parsedID)).map((x) =>
          documentToArrayFields(x),
        );
      }
      res.json({ result: result, succesful: true, message: 'filtered succesfully' } as serverResponse);
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  app.post('/api/join/:transactionID', async (req, res) => {
    const body = req.body as joinRequest;
    const collectionName1: string = body.collectionName1;
    const collectionName2: string = body.collectionName2;
    const fieldNames: [string, string] = body.fieldNames;
    const otherFieldNameMap: undefined | Map<string, string> = body.otherFieldNameMap;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    let result: undefined | Array<Array<Field>> = undefined;
    try {
      if (fieldNames[0].startsWith('_') || fieldNames[1].startsWith('_')) {
        const collection = await joinOnNonTraversables(
          db,
          collectionName1,
          collectionName2,
          new Map([[fieldNames[1], fieldNames[0]]]),
          parsedID,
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
          parsedID,
        );

        const documentsSet = collection.documents;
        result = Array.from(documentsSet).map((x) => documentToArrayFields(x));
      }

      if (result) {
        res.json({ result: result, succesful: true, message: 'joined succesful' } as serverResponse);
      } else {
        // i cannot make the join go wrong.. so cannot be tested this part
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: 'error while performing the join, internal server error occured',
        };
        res.status(500).json(response);
      }
      return;
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  app.post('/api/project/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body = req.body as projectRequest;
    const collectionName = body.collectionName;
    const fieldNames = body.fieldNames;

    try {
      const userAuths = getAuthsFromCookie(req);
      const collection = await db.getCollection(collectionName, parsedID, userAuths);
      // i cannot make getCollection go wrong so this code cannot be tested
      if (!collection) {
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: 'Collection does not exist in the database',
        };
        res.status(400).json(response);
        return;
      }
      const projectedCollection = project(collection, new Set(fieldNames));
      const result = Array.from(projectedCollection.documents).map((x) => documentToArrayFields(x));
      res.json({ result: result, succesful: true, message: 'collection not found' } as serverResponse);
    } catch (err) {
      // cannot be tested  - will be exected when problem in b-tree
      handleAPIError(res, err as Error);
    }
  });

  app.post('/api/group/:transactionID', async (req, res) => {
    const body: groupRequest = req.body as groupRequest;
    const colName1 = body.colName1;
    const groupFieldName = body.groupFieldName;
    const operatorFieldName = body.operatorFieldName;
    const operator = body.operator;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    try {
      let result = undefined;
      if (groupFieldName.startsWith('_')) {
        const docArray = await groupOnNonTraversable(
          db,
          colName1,
          groupFieldName,
          operatorFieldName,
          operator,
          parsedID,
        );
        result = Array.from(docArray).map((x) => documentToArrayFields(x));
      } else {
        const docArray = await groupOnTraversable(db, colName1, groupFieldName, operatorFieldName, operator, parsedID);
        result = Array.from(docArray).map((x) => documentToArrayFields(x));
      }

      if (result) {
        res.json({ result: result, succesful: true, message: 'joined succesful' } as serverResponse);
      } else {
        // cannot make groupOnNonTraversable go wrong (btree or smhtin) so cannot test this
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: `result is undefined, internal server error occured `,
        };
        res.status(400).json(response);
      }
    } catch (err) {
      handleAPIError(res, err as Error);
    }
  });

  type userinfo = {
    username: Value;
    flags: Array<string>;
  };

  app.get('/user-management', async (_req, res) => {
    console.log('USER MANAGEMENT');
    // get usernames
    const usersCollection: Collection = (await db.getCollection('Users')) as Collection;
    const usersDocuments = usersCollection.documents;

    const users: { [id: string]: userinfo } = {};

    for (const document of usersDocuments) {
      const username = document.get('id') as Value;
      const userinfo: userinfo = { username: username, flags: new Array<string>() };
      userinfo.flags = ['test', 'test2'];
      users[username as string] = userinfo;
    }
    console.log(users);

    res.render('user-management.hbs', { title: 'user management', users: users });
  });

  // Cleanup logic
  let cleanedUp = false;
  async function cleanup(forced = false) {
    if (cleanedUp) return;
    cleanedUp = true;
    process.removeListener('SIGINT', onInt); // Don't clean up twice.
    process.removeListener('SIGTERM', onInt);
    if (!silent) console.log('Cleaning up...');
    if (databaseFile) {
      try {
        await databaseFile.close(!silent && !forced);
        if (!silent) console.log('File closed');
      } catch (err) {
        console.error('Error closing file:', err);
      }
    }
    server.close(() => {
      if (!silent) console.log('Server closed');
      if (process.env['NODE_ENV'] !== 'test') {
        process.exit(0); // Only exit in non-test environments
      }
    });
  }

  // Cleanup logic
  function onInt() {
    cleanup(true).catch((err) => {
      console.error('Error during cleanup:', err);
      process.exit(1); // Exit with error code
    });
  }
  process.on('SIGINT', onInt);

  process.on('SIGTERM', onInt);

  if (wait) {
    await finishP;
  }
  return [() => server.close(finish), finishP];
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

function handleAPIError(res: Response, error: Error) {
  if (error.message.includes(RECOVERABLE_ERROR_KEYWORD)) {
    const response: errorResponse = {
      result: undefined,
      succesful: false,
      message: error.message.replace(RECOVERABLE_ERROR_KEYWORD, ''),
    };
    res.status(200).json(response);
  } else {
    const response: errorResponse = {
      result: undefined,
      succesful: false,
      message: error.message,
    };
    res.status(400).json(response);
    server.close(finish);
  }
}