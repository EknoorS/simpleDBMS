// @author Eknoor Singh
// @date 2024-12-01

import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { fileURLToPath } from 'url';
import path from 'path';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import {
  Cursor,
  Database,
  type Field,
  type FieldBTreeKey,
  type Value,
  type Document,
  type Collection,
} from './simpledbms.mjs';
import { RealFile, type File } from './file.mjs';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const __filename = fileURLToPath(import.meta.url); // get the resolved path to the file
  const __dirname = path.dirname(__filename); // get the name of the directory
  const tempFilePath = path.join(__dirname, 'database.db');
  const realFile = new RealFile(tempFilePath);

  while (true) {
    await startServer(realFile).catch((error) => {
      console.log('Error running the server ', error);
    });
  }
}

export type traverseBody = {
  startValue: Value; // or the expected type, e.g., number
  collectionName: string;
  fieldName: string;
  sortOrder: boolean; // or string, depending on the application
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

export async function startServer(databaseFile: File, wait = true): Promise<[() => void, Promise<void>]> {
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
  app.use(cookieParser());

  const users: { username: string; passwordHash: string }[] = [];
  const SECRET: string = 'secret';

  // Login API
  app.post('/api/login', async (req: Request, res: Response) => {
    const { username, password } = req.body as loginRequest;
    const user = users.find((u) => u.username === username);

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      res.status(401).json({ message: 'Invalid credentials' });
    }
    const token: string = jwt.sign({ username }, SECRET, { expiresIn: '1h' });
    res.cookie('token', token, { httpOnly: true, secure: true, sameSite: 'strict' });
    res.json({ succesful: true, message: 'Logged in successfully'} as response);
    return;
  });

  // Signup API
app.post("/api/signup", async (req, res) => {
  const { username, password } = req.body;
  const passwordHash = await bcrypt.hash(password, 10);
  users.push({ username, passwordHash });
  res.status(201).json({ message: "User created" });
});

// Get user info
app.get("/api/me", (req, res) => {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ message: "Unauthorized" });

  try {
      const decoded = jwt.verify(token, SECRET);
      res.json({ username: (decoded as any).username });
  } catch {
      res.status(401).json({ message: "Invalid token" });
  }
});

// Logout
app.post("/api/logout", (req, res) => {
  res.clearCookie("token");
  res.json({ message: "Logged out" });
});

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
      if (documentsSetArray === undefined) {
        res.status(400).json({ error: 'Collection is undefined' });
        return;
      }
      const map1 = Array.from(documentsSetArray.documents).map((x) => Array.from(x));
      res.json(map1); // Send the transformed array of objects
    } catch (error) {
      console.error('Error fetching collection documents: ', error);
      res.status(500).json({ error: 'Failed to fetch collection documents' });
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

    // Validate and populate the Set with fields
    for (const item of requestBody) {
      if (item.name !== undefined && item.value !== undefined) {
        const field: Field = { name: item.name, value: item.value };
        fieldSet.add(field);
      } else {
        res.status(400).json({ message: 'Invalid Field format' });
        return; // Exit the app.post function
      }
    }
    // insert the document
    try {
      await db.createDocument(fieldSet, collectionName);
      res.status(200).json(Array.from(fieldSet));
    } catch (error) {
      res.status(500).json({ message: error });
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
    } catch (error) {
      res.status(400).json({ message: error });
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
        res.json([...document]);
        return;
      } else {
        res.status(400).json({ message: 'Document is invalid' });
      }
    } catch (error) {
      res.status(400).json({ message: error });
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
    const result = await globalCursor.retrieveDocument();
    if (result) {
      res.json([...result]);
      return;
    } else {
      res.status(400).json({ message: 'Document is invalid' });
    }
  });
  app.get('/api/traverse/next', async (_req, res) => {
    if (globalCursor !== undefined) {
      await globalCursor.advanceCursor();
      if (!globalCursor.isDoneTraversing()) {
        const result = await globalCursor.retrieveDocument();

        if (result) {
          res.json({ document: [...result], message: 'There is a next' });
          return;
        } else {
          res.status(400).json({ message: 'Document is invalid' });
          return;
        }
      } else {
        res.json({ document: undefined, message: 'Done traversing' });
        return;
      }
    } else {
      res.status(400).json({ message: 'cursor not initialised' });
      return;
    }
  });

  /*
  // maak een error handler. Dit wordt opgeroepen na  door express zelf. Daarin moet ik server.close oproepen en in de close moet ik finish() executen om server.ts opnieuw laten uitvoeren
  () => {
    // send error to client (pbb automatic)
    // print error to console
    finish();
  }*/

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
  if (wait) {
    await finishP;
  }
  return () => server.close();
}
