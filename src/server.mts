// @author Eknoor Singh, Vladislav Morozov, Mats Van Hamel, Ward Van Nuffelen
// @date 2025-3-18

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
  FLAGCOLLECTIONNAME,
  //RECOVERABLE_ERROR_KEYWORD,
} from './simpledbms.mjs';
import { RealFile, type File } from './file.mjs';
import {
  filterNonTraversable,
  filterTraversable,
  groupOnNonTraversable,
  groupOnTraversable,
  joinOnNonTraversables,
  joinOnTraversables,
  sortNonTraversable,
  sortTraversable,
  paginate,
  sortTraversablePaginated,
  filterTraversablePaginated,
  joinOnTraversablesPaginated,
} from './servermodules/dataprocessing.mjs';
import { createAuthRoutes, SECRET, getAuthsFromCookie, getAuthsFromDB, isAuthenticated } from './routes/auth-route.mjs';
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
  groupRequest,
  createCollectionRequest,
  startTransactionRequest,
  startTransactionResponse,
  filteredPageRequest,
  joinPageRequest,
  pageRequest,
  pageResponse,
  sortedPageRequest,
  CollectionPermissions,
  cookie,
  buildHNSWIndexRequest,
  deleteHNSWIndexRequest,
  hasHNSWIndexRequest,
  hasHNSWIndexResponse,
} from './servermodules/server-request-responses.mjs';
import {
  AUTHFIELDNAME,
  createFlag,
  createUser,
  decompressUserFlags,
  deleteFlag,
  getAvailableFlags,
  getFlagsFromUser,
  setupAuthCollections,
  setUserAdmin,
  setUserCollectionFlag,
  USERCOLLECTIONNAME,
  type tokenPayload,
} from './servermodules/auth.mjs';
import { NetworkNode, ReplicationNode } from './sync.mjs';

/* c8 ignore next 16 unreachable */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
  const __dirname = path.dirname(__filename); // get the name of the directory
  const tempFilePath = path.join(__dirname, process.argv[2] || 'database.db');
  const realFile = new RealFile(tempFilePath);

  const httpPort = parseInt(process.argv[3]) || 3000;
  const knownAs = process.argv[4] || 'localhost';
  const replicationPort = parseInt(process.argv[5]) || 3001;

  const currentHost = new NetworkNode(knownAs, replicationPort);

  const replicationHosts: Array<NetworkNode> = [];
  for (let i = 6; i < process.argv.length; i += 2) {
    const host = process.argv[i];
    const port = parseInt(process.argv[i + 1]);
    replicationHosts.push(new NetworkNode(host, port));
  }

  while (true) {
    const promise = await startServer(realFile, httpPort, currentHost, replicationHosts).catch((error) => {
      console.log('Error running the server ', error);
    });

    if (promise) {
      await promise[1];
    }
  }
}

export async function startServer(
  databaseFile: File,
  httpPort: number,
  currentHost: NetworkNode,
  replicationHosts: Array<NetworkNode> = [],
  wait = true,
  silent = false,
  withFirstAdminUser = false,
): Promise<[() => void, Promise<void>]> {
  let finish: () => void;
  const finishP = new Promise<void>((res, _rej) => (finish = res));
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
  const __dirname = path.dirname(__filename); // get the name of the directory

  const RECOVERABLE_ERROR_KEYWORD = '{recoverable}';

  /**
   * SETUP WEBPAGE BENEATH
   */
  const server = app.listen(httpPort, () => {
    if (!silent) console.log(`Server running on http://localhost:${httpPort}`);
  });

  // makes possible to use user in the views (get the name if logged in or null if not logged in)
  const authenticateUser = (req: Request, res: Response, next: NextFunction): void => {
    const token: string | undefined = req.cookies?.['token'] as string; // Ensure type safety

    if (!token) {
      res.locals['user'] = null; // No user authenticated
      return next();
    }

    try {
      const decoded = jwt.verify(token, SECRET); // Verify and decode JWT

      res.locals['user'] = decoded; // Make user available in Handlebars
    } catch {
      res.locals['user'] = null; // Invalid token
    }

    next();
  };

  const isAdmin = (req: Request, res: Response, next: NextFunction): void => {
    try {
      const auths = getAuthsFromCookie(req);
      if (auths === undefined) {
        res.locals['isAdmin'] = false;
      } else if (auths.admin === true) {
        res.locals['isAdmin'] = true;
      } else {
        res.locals['isAdmin'] = false;
      }
    } catch {
      res.locals['isAdmin'] = false;
    }

    next();
  };

  app.use((req, res, next) => {
    res.locals['isActiveMe'] = req.path === '/me';
    res.locals['isActiveUserManagement'] = req.path === '/user-management';
    res.locals['isActiveFlags'] = req.path === '/flags';
    next();
  });
  app.use(express.json({ limit: '50mb' }));
  app.use(express.static(path.join(__dirname, '../build/user-interface')));
  app.use(express.static(path.resolve(__dirname, 'user-interface')));
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(authenticateUser);
  app.use(isAdmin);
  app.use((req, res, next) => {
    res.locals['currentPath'] = req.path; // Make currentPath available in all templates
    next();
  });
  // Set Handlebars as the view engine
  app.engine(
    'hbs',
    engine({
      helpers: {
        eq: (a: unknown, b: unknown) => a === b, // Define the eq helper
        not: (value: unknown) => !value, // Ensure `not` helper is also defined
        and: (a: unknown, b: unknown) => a && b,
        includes: function (item: string, list: Set<string>) {
          return list && list.has(item);
        },
        flagIncludesCollection: (array: string[], value: string) => Array.isArray(array) && array.includes(value),
        onclickRemoveFlag: function (userId: string, flag: string) {
          return `removeFlag('${userId}', '${flag}')`;
        },
        ifCond: (condition: unknown, trueValue: string, falseValue = ''): string => {
          return condition ? trueValue : falseValue;
        },
      },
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
      /* c8 ignore next 3 unreachable */
    } catch {
      await databaseFile.create();
    }
  }

  const db: Database = await Database.open(databaseFile);

  if (!(await db.userOrFlagCollectionsExist())) {
    await setupAuthCollections(db);
  }

  if (withFirstAdminUser) {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME]));
    if ((await db.getCollection(USERCOLLECTIONNAME, transactionID))?.documents.size === 0) {
      const firstAdminUser = 'admin';
      const firstAdminPassword = 'admin';
      await createUser(db, firstAdminUser, firstAdminPassword, transactionID);
    }
    await db.commit(transactionID);
  }

  const replicationNode =
    replicationHosts.length > 0 ? new ReplicationNode(currentHost, replicationHosts, db) : undefined;

  const getLeaderString = () => {
    if (replicationNode === undefined || replicationNode.isLeader()) return '';
    const leader = replicationNode.getLeader();
    if (leader === undefined) return 'Unknown';
    // if the leader's IP is unique among replication nodes, don't show the port
    if (replicationHosts.filter((host) => host.address.ip === leader.ip).length === 1) {
      return leader.ip;
    } else {
      return `${leader.ip}:${leader.port}`;
    }
  };

  app.use(createAuthRoutes(db, replicationNode, replicationHosts));

  /**
   *  GET REQUEST DONE
   *
   * Render the index.html file when on the root page of the webapplication
   *
   */
  app.get('/', (_req, res) => {
    // Check if the user is authenticated
    res.render('homepage', {
      title: 'Documents Viewer',
      isLeader: replicationNode === undefined || replicationNode.isLeader(),
      leader: getLeaderString(),
    });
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
      if (!error.message.includes(RECOVERABLE_ERROR_KEYWORD)) server.close(finish);
    }
  });
  app.get('/login', (req, res) => {
    const token = (req.cookies as cookie).token;
    try {
      jwt.verify(token, SECRET);
      return res.redirect('/');
    } catch {
      return res.render('login', {
        title: 'Login Page',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
    }
  });

  app.get('/register', (req, res) => {
    const token = (req.cookies as cookie).token;
    try {
      jwt.verify(token, SECRET);
      return res.redirect('/');
    } catch {
      return res.render('register', {
        title: 'Register Page',
        isLeader: replicationNode === undefined || replicationNode.isLeader(),
        leader: getLeaderString(),
      });
    }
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
      /* c8 ignore next 5 unreachable */
    } catch (err) {
      await handleAPIError(res, err as Error);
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
      await handleAPIError(res, err as Error);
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
    try {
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
      const userAuths = await getAuthsFromDB(req, db);
      const collection: Collection | undefined = (await db.getCollection(
        collectionName,
        parsedID,
        userAuths,
      )) as Collection; // Assume this returns a Set
      if (collection === undefined) {
        const response: errorResponse = {
          result: undefined,
          succesful: false,
          message: 'Collection is undefined',
        };
        res.status(400).json(response);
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
      await handleAPIError(res, err as Error);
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
      const userAuths = await getAuthsFromDB(req, db);
      await db.createEmptyCollection(collectionName, parsedID, userAuths, true);
      // Get the updated list of collection names asynchronously
      const collectionNames = await db.getCollectionAccess(parsedID);
      collectionNames.delete(FLAGCOLLECTIONNAME); // Remove the flag collection name from the set
      collectionNames.delete(USERCOLLECTIONNAME);

      // Respond with the updated list of collection names and a success message
      const response: newCollectionResponse = {
        result: Array.from(collectionNames),
        succesful: true,
        message: 'Empty collection created!',
      };
      res.status(201).json(response);
    } catch (err) {
      await handleAPIError(res, err as Error);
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
      const userAuths = await getAuthsFromDB(req, db);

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
          await handleAPIError(res, err as Error);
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
      await handleAPIError(res, err as Error);
    }
  });

  app.delete('/api/delete-field/:transactionID', async (req: Request, res: Response) => {
    try {
      const userAuths = await getAuthsFromDB(req, db);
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
      await handleAPIError(res, err as Error);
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
      const userAuths = await getAuthsFromDB(req, db);
      await db.addField(collectionName, documentId, newField, parsedID, userAuths);
      // Respond to the client
      const response: addFieldResponse = { result: newField, succesful: true, message: 'Field added succesfuly' };
      res.status(200).json(response);
    } catch (err) {
      await handleAPIError(res, err as Error);
    }
  });

  // delete collection
  app.delete('/api/delete-collection/:transactionID/:collectionName', async (req: Request, res) => {
    const { transactionID, collectionName } = req.params;
    const parsedID = parseInt(transactionID);
    try {
      const userAuths = await getAuthsFromDB(req, db);
      await db.deleteCollection(collectionName, parsedID, userAuths);
      const response: deleteCollectionResponse = {
        result: undefined,
        succesful: true,
        message: `Collection ${collectionName} deleted succesfuly`,
      };
      res.status(200).json(response);
    } catch (err) {
      await handleAPIError(res, err as Error);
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
      const userAuths = await getAuthsFromDB(req, db);
      await db.deleteDocument(documentId, collectionName, parsedID, userAuths);
      // Respond to the client
      const response: deleteDocuementResponse = {
        result: undefined,
        succesful: true,
        message: `Document deleted succesfuly`,
      };
      res.status(200).json(response);
    } catch (err) {
      await handleAPIError(res, err as Error);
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
      const userAuths = await getAuthsFromDB(req, db);
      await db.changeFieldValue(collectionName, documentId, fieldName, newValue, parsedID, userAuths);
      const storedValue = await db.getField(collectionName, documentId, fieldName, parsedID, userAuths);
      if (storedValue !== undefined) {
        const response: mutateFieldResponse = {
          result: storedValue,
          succesful: true,
          message: `Field ${storedValue.name}  changed to ${storedValue.value}`,
        };
        res.status(200).json(response);
      }
    } catch (err) {
      await handleAPIError(res, err as Error);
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
      const userAuths = await getAuthsFromDB(req, db);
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
      }
    } catch (err) {
      await handleAPIError(res, err as Error);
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
      await handleAPIError(res, err as Error);
    }
  });

  app.post('/api/get-document/:transactionID', async (req, res) => {
    const body = req.body as getDocumentRequest;
    const documentId = body.documentId;
    const collectionName = body.collectionName;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    try {
      const userAuths = await getAuthsFromDB(req, db);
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
          message: `Document with ID ${documentId} does not exist`,
        };
        res.status(400).json(response);
      }
    } catch (err) {
      // treedt op als docID of collectionName invalid is.
      await handleAPIError(res, err as Error);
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
      const userAuths = await getAuthsFromDB(req, db);
      globalCursor = await db.createCursor(
        collectionName,
        fieldName,
        btreeKey,
        undefined,
        sortOrder,
        undefined,
        true,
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
      }
    } catch (err) {
      await handleAPIError(res, err as Error);
    }
  });

  app.get('/api/traverse/next/:transactionID', async (req: Request, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    if (globalCursor !== undefined) {
      await globalCursor.advanceCursor(parsedID);

      if (!globalCursor.isDoneTraversing(parsedID)) {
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

    const userAuths = await getAuthsFromDB(req, db);
    try {
      result = (await db.search(collectionName, query, parsedID, userAuths)).map(documentToArrayFields);
      res.json({ result: result, succesful: true, message: 'searched succesfully' } as serverResponse);
    } catch (err) {
      await handleAPIError(res, err as Error);
    }
  });

  app.post('/api/has-hnsw/:transactionID', async (req, res) => {
    const body = req.body as hasHNSWIndexRequest;
    const collectionName: string = body.collectionName;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    // const userAuths = await getAuthsFromDB(req, db);
    // TO DO: I noticed you don't need auth for this func? Does this have to change @ Mats / Eknoor ?
    try {
      const result = await db.hasHNSWIndex(collectionName, parsedID);
      res.json({
        result: result,
        succesful: true,
        message: 'HNSW index existence checked succesfully',
      } as hasHNSWIndexResponse);
    } catch (err) {
      await handleAPIError(res, err as Error);
    }
  });

  app.post('/api/build-hnsw/:transactionID', async (req, res) => {
    const body = req.body as buildHNSWIndexRequest;
    const collectionName: string = body.collectionName;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    // const userAuths = await getAuthsFromDB(req, db);
    // TO DO: I noticed you don't need auth for this func? Does this have to change @ Mats / Eknoor ?
    try {
      await db.buildHNSWIndex(collectionName, parsedID);
      res.json({ result: undefined, succesful: true, message: 'HNSW index built succesfully' } as serverResponse);
    } catch (err) {
      await handleAPIError(res, err as Error);
    }
  });

  app.post('/api/delete-hnsw/:transactionID', async (req, res) => {
    const body = req.body as deleteHNSWIndexRequest;
    const collectionName: string = body.collectionName;

    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);

    // const userAuths = await getAuthsFromDB(req, db);
    // TO DO: I noticed you don't need auth for this func? Does this have to change @ Mats / Eknoor ?
    try {
      await db.deleteHNSWIndex(collectionName, parsedID);
      res.json({ result: undefined, succesful: true, message: 'HNSW index deleted succesfully' } as serverResponse);
    } catch (err) {
      await handleAPIError(res, err as Error);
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

    const userAuths = await getAuthsFromDB(req, db);
    try {
      if (fieldName.startsWith('_')) {
        result = (await sortNonTraversable(db, collectionName, fieldName, ascending, parsedID, userAuths)).map((x) =>
          documentToArrayFields(x),
        );
      } else {
        result = (await sortTraversable(db, collectionName, fieldName, ascending, parsedID, userAuths)).map((x) =>
          documentToArrayFields(x),
        );
      }
      res.json({ result: result, succesful: true, message: 'sorted succesfully' } as serverResponse);
    } catch (err) {
      await handleAPIError(res, err as Error);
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

    const userAuths = await getAuthsFromDB(req, db);
    try {
      if (fieldName.startsWith('_')) {
        result = (
          await filterNonTraversable(db, collectionName, fieldName, startValue, endValue, parsedID, userAuths)
        ).map((x) => documentToArrayFields(x));
      } else {
        result = (
          await filterTraversable(db, collectionName, fieldName, startValue, endValue, parsedID, userAuths)
        ).map((x) => documentToArrayFields(x));
      }
      res.json({ result: result, succesful: true, message: 'filtered succesfully' } as serverResponse);
    } catch (err) {
      await handleAPIError(res, err as Error);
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

    const userAuths = await getAuthsFromDB(req, db);
    try {
      if (fieldNames[0].startsWith('_') || fieldNames[1].startsWith('_')) {
        const collection = await joinOnNonTraversables(
          db,
          collectionName1,
          collectionName2,
          new Map([[fieldNames[1], fieldNames[0]]]),
          parsedID,
          userAuths,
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
          userAuths,
        );

        const documentsSet = collection.documents;
        result = Array.from(documentsSet).map((x) => documentToArrayFields(x));
      }

      if (result) res.json({ result: result, succesful: true, message: 'joined succesful' } as serverResponse);
      return;
    } catch (err) {
      await handleAPIError(res, err as Error);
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

    const userAuths = await getAuthsFromDB(req, db);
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
          userAuths,
        );
        result = Array.from(docArray).map((x) => documentToArrayFields(x));
      } else {
        const docArray = await groupOnTraversable(
          db,
          colName1,
          groupFieldName,
          operatorFieldName,
          operator,
          parsedID,
          userAuths,
        );
        result = Array.from(docArray).map((x) => documentToArrayFields(x));
      }
      if (result) res.json({ result: result, succesful: true, message: 'joined succesful' } as serverResponse);
    } catch (err) {
      await handleAPIError(res, err as Error);
    }
  });

  app.post('/api/getPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: pageRequest = req.body as pageRequest;
    const colName = body.colName;
    const startId = body.startId;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const result = await paginate(db, colName, sortOrder, startId, amount, inclusive, parsedID, userAuths);
      if (result.length < 1) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Collection empty`,
          lastPage: false,
          emptyCollection: true,
        };
        res.json(response);
      } else if (result[0] === undefined) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const documents = [];
        for (const element of result) {
          const doc = documentToArrayFields(element);
          documents.push(doc);
        }
        const response: pageResponse = {
          result: documents,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/getSortedPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: sortedPageRequest = req.body as sortedPageRequest;
    const colName = body.colName;
    const fieldName = body.fieldName;
    const startId = body.startId;
    const startValue = body.startValue;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const result = await sortTraversablePaginated(
        db,
        colName,
        fieldName,
        sortOrder,
        startValue,
        startId,
        amount,
        inclusive,
        parsedID,
        userAuths,
      );
      if (result[0] === undefined) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const documents = [];
        for (const element of result) {
          const doc = documentToArrayFields(element);
          documents.push(doc);
        }
        const response: pageResponse = {
          result: documents,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/getFilteredPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: filteredPageRequest = req.body as filteredPageRequest;
    const colName = body.colName;
    const fieldName = body.fieldName;
    const startIdPage = body.startIdPage;
    const startValuePage = body.startValuePage;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const endValue = body.endValue;
    const startValue = body.startValue;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const result = await filterTraversablePaginated(
        db,
        colName,
        fieldName,
        startValue,
        endValue,
        sortOrder,
        startIdPage,
        startValuePage,
        amount,
        inclusive,
        parsedID,
        userAuths,
      );
      if (result[0] === undefined) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const documents = [];
        for (const element of result) {
          const doc = documentToArrayFields(element);
          documents.push(doc);
        }
        const response: pageResponse = {
          result: documents,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/getJoinedPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: joinPageRequest = req.body as joinPageRequest;
    const collectionName1 = body.collectionName1;
    const collectionName2 = body.collectionName2;
    const travFieldName1 = body.travFieldName1;
    const travFieldName2 = body.travFieldName2;
    const startId1 = body.startId1;
    const startValue1 = body.startValue1;
    const startId2 = body.startId2;
    const startValue2 = body.startValue2;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const documents = await joinOnTraversablesPaginated(
        db,
        collectionName1,
        collectionName2,
        travFieldName1,
        travFieldName2,
        startId1,
        startValue1,
        startId2,
        startValue2,
        amount,
        inclusive,
        sortOrder,
        new Map<string, string>(),
        parsedID,
        userAuths,
      );
      if (documents.length < 1) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const result = documents.map((x) => documentToArrayFields(x));
        const response: pageResponse = {
          result: result,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      await handleAPIError(res, err as Error);
    }
  });

  app.get('/me', isAuthenticated, async (_req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const flags = Array.from(await getFlagsFromUser(db, (res.locals['user'] as tokenPayload).username, transactionID));
    await db.commit(transactionID);

    res.render('profile', {
      title: 'Profile',
      flags: flags,
      isLeader: replicationNode === undefined || replicationNode.isLeader(),
      leader: getLeaderString(),
    });
  });

  // render the user management page
  app.get('/user-management', isAuthenticated, async (_req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const users = await getUsers(db, transactionID);
    const availableFlags = await getAvailableFlags(db, transactionID);
    await db.commit(transactionID);
    res.render('user-management.hbs', {
      title: 'User Management',
      users: users,
      availableFlags: Array.from(availableFlags),
      isLeader: replicationNode === undefined || replicationNode.isLeader(),
      leader: getLeaderString(),
    });
  });

  // Make user admin
  app.post('/api/make-admin/:userid', isAdmin, async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const { userid } = req.params;

    if (res.locals['isAdmin']) {
      try {
        await setUserAdmin(db, userid, true, transactionID);
        await db.commit(transactionID);
        res.status(200).json({ message: `User ${userid} is now an admin` });
      } catch (err) {
        await db.commit(transactionID);
        await handleAPIError(res, err as Error);

        return;
      }
    } else {
      await db.commit(transactionID);
      res.status(403).json({ message: 'You are not authorized to perform this action' });
    }
  });

  // remove the admin status of a user
  app.post('/api/remove-admin/:userid', isAdmin, async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const { userid } = req.params;
    if (res.locals['isAdmin']) {
      try {
        await setUserAdmin(db, userid, false, transactionID);
        await db.commit(transactionID);
        res.status(200).json({ message: `User ${userid} is now a user` });
      } catch (err) {
        await db.commit(transactionID);
        await handleAPIError(res, err as Error);
        return;
      }
    } else {
      await db.commit(transactionID);
      res.status(403).json({ message: 'You are not authorized to perform this action' });
    }
  });

  // Render the flags page
  app.get('/flags', isAuthenticated, async (_req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const collections = Array.from(await db.getCollectionNames());
    const flags = (await buildFlagsStructure(db, transactionID)).map((flag) => ({
      ...flag,
      collectionsNotEmpty: collections.length !== 0,
    }));
    await db.commit(transactionID);
    res.render('flags', {
      flags: flags,
      collections: collections,
      title: 'Groups',
      collectionsNotEmpty: collections.length !== 0,
      isLeader: replicationNode === undefined || replicationNode.isLeader(),
      leader: getLeaderString(),
    });
  });

  // flag permissions edit route
  app.post('/api/flags/:flagName', isAdmin, async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const flagName = req.params['flagName'];
    const updatedPermissions = req.body as CollectionPermissions; // { collectionName: { read: true/false, write: true/false }, ... }
    if (!res.locals['isAdmin']) {
      await db.commit(transactionID);
      res.status(403).json({ message: 'You are not authorized to perform this action' });
      return;
    }
    try {
      for (const key in updatedPermissions) {
        if (key) {
          if (updatedPermissions[key].read) {
            await db.setCollectionPermission(key, flagName, 'read', true, transactionID);
          } else {
            await db.setCollectionPermission(key, flagName, 'read', false, transactionID);
          }
          if (updatedPermissions[key].write) {
            await db.setCollectionPermission(key, flagName, 'write', true, transactionID);
          } else {
            await db.setCollectionPermission(key, flagName, 'write', false, transactionID);
          }
        }
      }
      await db.commit(transactionID);
      res.status(200).json({ message: 'Permissions updated successfully' });
    } catch (err) {
      await db.commit(transactionID);
      await handleAPIError(res, err as Error);
    }
  });

  // api route to delete a flag
  app.post('/api/delete-flag/:flag', async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const { flag } = req.params;
    try {
      await deleteFlag(db, flag, transactionID);
      await db.commit(transactionID);
      res.status(200).json({ message: `Flag ${flag} deleted` });
    } catch (error) {
      const err = error as Error;
      await db.commit(transactionID);
      await handleAPIError(res, err);
    }
  });

  // api route to add a flag to a user
  app.post('/api/add-flag/:userid/:flag', async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const flagSet = await getAvailableFlags(db, transactionID);

    if (!flagSet.has(req.params.flag)) {
      await db.commit(transactionID);
      res.status(400).json({ message: 'flag is not available or valid' } as serverResponse);
      return;
    }
    try {
      await setUserCollectionFlag(db, req.params.userid, req.params.flag, true, transactionID);
      await db.commit(transactionID);
      res.json({ message: `Flag ${req.params.flag} added to user ${req.params.userid}` });
    } catch (error) {
      await db.commit(transactionID);
      await handleAPIError(res, error as Error);
    }
  });

  // api route to remove a flag from a user
  app.post('/api/remove-flag/:userid/:flag', async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    const flagSet = await getAvailableFlags(db, transactionID);

    if (!flagSet.has(req.params.flag)) {
      await db.commit(transactionID);
      res.status(400).json({ message: 'flag is not available / valid' });
      return;
    }
    try {
      await setUserCollectionFlag(db, req.params.userid, req.params.flag, false, transactionID);
      await db.commit(transactionID);
      res.status(200).json({ message: `Flag ${req.params.flag} removed from user ${req.params.userid}` });
    } catch (error) {
      await handleAPIError(res, error as Error, transactionID, db);
    }
  });

  // api route to create a flag in general
  app.post('/api/create-flag/:flagName', async (req, res) => {
    const transactionID = await db.startTransaction(new Set([USERCOLLECTIONNAME, FLAGCOLLECTIONNAME]));
    try {
      await createFlag(db, req.params.flagName, transactionID);
      await db.commit(transactionID);
      res.json({
        result: undefined,
        message: `Flag ${req.params.flagName} created`,
        succesful: true,
      } as serverResponse);
    } catch (error) {
      await db.commit(transactionID);
      await handleAPIError(res, error as Error);
    }
  });

  app.post('/api/getPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: pageRequest = req.body as pageRequest;
    const colName = body.colName;
    const startId = body.startId;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const result = await paginate(db, colName, sortOrder, startId, amount, inclusive, parsedID, userAuths);
      if (result.length < 1) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Collection empty`,
          lastPage: false,
          emptyCollection: true,
        };
        res.json(response);
      } else if (result[0] === undefined) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const documents = [];
        for (const element of result) {
          const doc = documentToArrayFields(element);
          documents.push(doc);
        }
        const response: pageResponse = {
          result: documents,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/getSortedPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: sortedPageRequest = req.body as sortedPageRequest;
    const colName = body.colName;
    const fieldName = body.fieldName;
    const startId = body.startId;
    const startValue = body.startValue;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const result = await sortTraversablePaginated(
        db,
        colName,
        fieldName,
        sortOrder,
        startValue,
        startId,
        amount,
        inclusive,
        parsedID,

        userAuths,
      );
      if (result.length < 1) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Collection empty`,
          lastPage: false,
          emptyCollection: true,
        };
        res.json(response);
      } else if (result[0] === undefined) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const documents = [];
        for (const element of result) {
          const doc = documentToArrayFields(element);
          documents.push(doc);
        }
        const response: pageResponse = {
          result: documents,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/getFilteredPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: filteredPageRequest = req.body as filteredPageRequest;
    const colName = body.colName;
    const fieldName = body.fieldName;
    const startIdPage = body.startIdPage;
    const startValuePage = body.startValuePage;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const endValue = body.endValue;
    const startValue = body.startValue;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const result = await filterTraversablePaginated(
        db,
        colName,
        fieldName,
        startValue,
        endValue,
        sortOrder,
        startIdPage,
        startValuePage,
        amount,

        inclusive,
        parsedID,
        userAuths,
      );
      if (result.length < 1) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Collection empty`,
          lastPage: false,
          emptyCollection: true,
        };
        res.json(response);
      } else if (result[0] === undefined) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const documents = [];
        for (const element of result) {
          const doc = documentToArrayFields(element);
          documents.push(doc);
        }
        const response: pageResponse = {
          result: documents,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/getJoinedPage/:transactionID', async (req, res) => {
    const { transactionID } = req.params;
    const parsedID = parseInt(transactionID);
    const body: joinPageRequest = req.body as joinPageRequest;
    const collectionName1 = body.collectionName1;
    const collectionName2 = body.collectionName2;
    const travFieldName1 = body.travFieldName1;
    const travFieldName2 = body.travFieldName2;
    const startId1 = body.startId1;
    const startValue1 = body.startValue1;
    const startId2 = body.startId2;
    const startValue2 = body.startValue2;
    const amount = body.amount;
    const inclusive = body.inclusive;
    const sortOrder = body.sortOrder;
    const userAuths = await getAuthsFromDB(req, db);
    try {
      const documents = await joinOnTraversablesPaginated(
        db,
        collectionName1,
        collectionName2,
        travFieldName1,
        travFieldName2,
        startId1,
        startValue1,
        startId2,
        startValue2,
        amount,
        inclusive,
        sortOrder,

        new Map<string, string>(),
        parsedID,
        userAuths,
      );
      if (documents.length < 1) {
        const response: pageResponse = {
          result: undefined,
          succesful: true,
          message: `Last page`,
          lastPage: true,
          emptyCollection: false,
        };
        res.json(response);
      } else {
        const result = documents.map((x) => documentToArrayFields(x));
        const response: pageResponse = {
          result: result,
          succesful: true,
          message: `Page retrieved`,
          lastPage: false,
          emptyCollection: false,
        };
        res.json(response);
      }
    } catch (err) {
      const error = err as Error;
      const response: errorResponse = { result: undefined, succesful: false, message: error.message };
      res.status(400).json(response);
      server.close(finish);
    }
  });

  app.post('/api/crash-server', () => {
    process.exit(1);
  });

  // close the server closing server logic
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
        /* c8 ignore next 2 */
        console.error('Error closing file:', err);
      }
    }

    server.close(() => {
      if (!silent) console.log('Server closed');
      /* c8 ignore next 3 unreachable */
      if (process.env['NODE_ENV'] !== 'test') {
        process.exit(0); // Only exit in non-test environments
      }
    });
  }

  // Cleanup logic
  /* c8 ignore next 6 unreachable */
  function onInt() {
    cleanup(true).catch((err) => {
      console.error('Error during cleanup:', err);
      process.exit(1); // Exit with error code
    });
  }
  process.on('SIGINT', onInt);

  process.on('SIGTERM', onInt);

  /* c8 ignore next 4 unreachable */
  if (wait) {
    await finishP;
  }
  return [() => server.close(finish), finishP];

  async function handleAPIError(res: Response, error: Error, transactionID?: number, db?: Database) {
    if (error.message.includes(RECOVERABLE_ERROR_KEYWORD)) {
      const response: errorResponse = {
        result: undefined,
        succesful: false,
        message: error.message.replace(RECOVERABLE_ERROR_KEYWORD, ''), // Oftentimes, the tag still gets displayed on the error msg in the GUI
      };
      if (transactionID && db) {
        await db.commit(transactionID);
      }
      res.status(400).json(response);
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

type userinfo = {
  username: Value;
  isAdmin: boolean;
  flags: Set<string>;
};

async function getUsers(db: Database, transactionID: number | undefined): Promise<{ [id: string]: userinfo }> {
  const usersCollection: Collection = (await db.getCollection('Users', transactionID)) as Collection;
  const users: { [id: string]: userinfo } = {};
  if (usersCollection) {
    const usersDocuments = usersCollection.documents;
    for (const document of usersDocuments) {
      const username = document.get('id') as Value;
      const isAdmin = decompressUserFlags(document.get(AUTHFIELDNAME) as string).admin;
      const userinfo: userinfo = { username: username, isAdmin: isAdmin, flags: new Set<string>() };
      userinfo.flags = await getFlagsFromUser(db, username as string, transactionID);
      users[username as string] = userinfo;
    }
    return users;
  } else {
    throw Error('Users collection has no users: Unpermitted request');
  }
}

interface FlagEntry {
  name: string;
  permissions: {
    read: string[];
    write: string[];
  };
}

async function buildFlagsStructure(db: Database, transactionID: number | undefined): Promise<FlagEntry[]> {
  const flagSet = await getAvailableFlags(db, transactionID); // Set<string>
  const flagList = Array.from(flagSet); // Use array for indexing
  const collections = await db.getCollectionNames();

  // Initialize each flag with empty read/write arrays
  const flagsStructure: FlagEntry[] = flagList.map((flag) => ({
    name: flag,
    permissions: {
      read: [],
      write: [],
    },
  }));

  for (const collectionName of collections) {
    const permissions = await db.getCollectionPermissionsFlags(collectionName); // Array<CollectionPermissionSchema>

    permissions.forEach((perm, index) => {
      if (!flagList[index]) return; // skip if no corresponding flag
      if (perm.read) flagsStructure[index].permissions.read.push(collectionName);
      if (perm.write) flagsStructure[index].permissions.write.push(collectionName);
    });
  }

  return flagsStructure;
}
