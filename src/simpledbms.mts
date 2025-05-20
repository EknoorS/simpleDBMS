// @author: Ward Van Nuffelen, Ilias Deschuyter, Rik Robben, Vladislav Morozov, Petar Vitorac, Mats Vanhamel
// @date: 2025-05-13

import { BLOCK_SIZE, PageTableFile, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';
import { BTree } from './btree.mjs';
import {
  StringVAConfig,
  DocumentBTreeConfig,
  FieldBTreeConfig,
  StringTripleVALBLConfig,
  LogBTreeConfig,
} from './btreeconfigs.mjs';
import { type ByteString } from './bytestring.mjs';
import { type File } from './file.mjs';
import { embed1, EMBEDDING_DIM, makeRawDBChunk, type Embedding } from './ollama-api.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';
import { lockAcquire, lockRelease, type AsyncLock } from './utils.mjs';
import {
  bitStringToBuffer,
  decompressFlags,
  DEFAULTPERMSFIELDNAME,
  flagNameToIndex,
  USERCOLLECTIONNAME,
  type userAuth,
} from './servermodules/auth.mjs';
import assert from 'node:assert';
import type { ReplicationEntry } from './sync.mjs';
import { HNSWIndex, Layer } from './vector-index.mjs';
import { PersistentArray } from './persistent-array.mjs';

/**
 * Type for values of Field objects
 */
export type Value = string | boolean | number;
/**
 * Type for collections of a database
 */
export type Collection = { name: string; documents: Set<Document> };
/**
 * Type for key of Field BTrees
 */
export type FieldBTreeKey = { value: Value; id: Value };
/**
 * Type for Fields
 * Non-traversable Fields have a name starting with "_".
 * If name doesn't start with "_", it is assumed the Field is traversable
 */
export type Field = { name: string; value: Value };
/**
 * Type for Documents
 */
export type Document = Map<string, Value>;

export type CollectionPermissionSchema = {
  valid: boolean;
  write: boolean;
  read: boolean;
};
export type Permission = keyof CollectionPermissionSchema;

export const permissionSchemaKeys: Array<keyof CollectionPermissionSchema> = ['valid', 'write', 'read'];

export type CollectionMetadata = { permissionFlags: Array<CollectionPermissionSchema> };

/**
 * Type for Documents with Metadata like embedding addresses
 */
export type DocumentWithMetadata = {
  document: Document;
  embeddingAddress?: [embeddingAddress: VirtualAddress, bucketAddress: VirtualAddress];
  indexAddress?: [node: VirtualAddress, layer: number];
};
/**
 * Type for concatenated VA
 */

export type TripleVirtualAddressLBL = {
  metadata: CollectionMetadata;
  virtualAddress1: VirtualAddress;
  virtualAddress2: VirtualAddress;
  virtualAddress3: VirtualAddress;
  linkedBucketListBytes: ByteString;
};
export type DoubleVirtualAddress = {
  virtualAddress1: VirtualAddress;
  virtualAddress2: VirtualAddress;
};

export type VirtualAddressAndLength = { virtualAddress: VirtualAddress; length: number; maxLength: number };

export type FatPointerAndCollectionList = { pointer: VirtualAddressAndLength; collections: string[] };

/**
 * ============================
 * Function name abbreviations:
 * ============================
 *
 * start
 * commit
 * CEC = createEmptyCollection
 * DC = deleteCollection
 * RC = renameCollection
 * CD = createDocument
 * DD = deleteDocument
 * AF = addField
 * DF = deteleField
 * CFV = changeFieldValue
 * RTF = renameTraversableFields
 * BI = buildHNSWIndex
 * DI = deleteHNSWIndex
 *
 * The map below maps the abbreviation to the function name of the function that needs to be called to revert the operation
 */
const abbreviationToRedoFunction: Map<string, string> = new Map([
  ['CEC', 'createEmptyCollection'],
  ['DC', 'deleteCollection'],
  ['RC', 'renameCollection'],
  ['CD', 'createDocument'],
  ['DD', 'deleteDocument'],
  ['AF', 'addField'],
  ['DF', 'deteleField'],
  ['CFV', 'changeFieldValue'],
  ['RTF', 'renameTraversableFields'],
  ['BI', 'buildHNSWIndex'],
  ['DI', 'deleteHNSWIndex'],
]);
const abbreviationToUndoFunction: Map<string, string> = new Map([
  ['CEC', 'deleteCollection'],
  ['DC', 'createCollection'],
  ['RC', 'renameCollection'],
  ['CD', 'deleteDocument'],
  ['DD', 'createDocument'],
  ['AF', 'deleteField'],
  ['DF', 'addField'],
  ['CFV', 'changeFieldValue'],
  ['RTF', 'renameTraversableFields'],
  ['BI', 'deleteHNSWIndex'],
  ['DI', 'buildHNSWIndex'],
]);
export type Arguments = (
  | { type: 0; value: Value | Field }
  | { type: 1; value: { name: string; documents: [string, Value][][] } }
  | { type: 2; value: [string, Value][] }
)[];
export type Operation = { function: string; redoArguments: Arguments; undoArguments: Arguments };
export type ArgumentValue = Value | Collection | Document | Field;
export type Log = Operation[];
const TRANSACTION_ID_RESTORE = -1;

export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_NAME = 30;
export const MAXIMUM_LENGTH_FIELD_VALUE = (BLOCK_SIZE - 13) / 8 - 4;
export const VIRTUAL_ADDRESS_LENGTH = 8;

export const ADDRESS_COLLECTION_BTREE = 0;
export const ADDRESS_LOG_BTREE = 8;
export const ADDRESS_TRANSACTION_ID = 16;
export const ADDRESS_REPLICATION_INFO = 24;

// At ADDRESS_REPLICATION_INFO, the following is stored at the given offsets:
export const OFFSET_REPLICATION_LOG_ADDRESS = 0;
export const OFFSET_REPLICATION_TERMS_ADDRESS = 4; // for each replication log entry, what is the term
export const OFFSET_CURRENT_TERM = 8;

export const MAX_FLAGS = 8;
export const BITS_PER_FLAG = permissionSchemaKeys.length;
export const FLAGS_BYTES = Math.ceil((MAX_FLAGS * BITS_PER_FLAG) / 8);

const FUNCTION_PERMISSIONS: Record<string, keyof CollectionPermissionSchema | 'admin'> = {
  createEmptyCollection: 'admin',
  deleteCollection: 'admin',
  renameCollection: 'admin',
  createDocument: 'write',
  deleteDocument: 'write',
  addField: 'write',
  deleteField: 'write',
  changeFieldValue: 'write',
  renameTraversableFields: 'write',
  createCursor: 'read',
  getDatabase: 'read',
  getCollection: 'read',
  getDocument: 'read',
  getField: 'read',
  getCollectionNames: 'read',
  search: 'read',
};

export const RECOVERABLE_ERROR_KEYWORD = '{recoverable}';
export const FLAGCOLLECTIONNAME = 'Flags';
const NO_HNSW_INDEX = 0;

export class Database {
  /** DATABASE FILE */
  private file: BlockFile;

  /** MULTI-USER CONTEXT */
  private transactionID: number = 0;
  methodLock: AsyncLock = [];
  private startTransactionLock: AsyncLock = [];
  private collectionAccess: Map<number, Set<string>> = new Map();

  /** REPLICATION */
  private replicationLog: PersistentArray;
  private replicationTerms: PersistentArray;

  /**
   * Creates an instance of the DataBase class
   *
   * @param file an empty file where all collections and their BTrees will be stored
   */
  private constructor(file: BlockFile) {
    this.file = file;
    this.replicationLog = new PersistentArray(file, 0); // dummy assignment
    this.replicationTerms = new PersistentArray(file, 0); // dummy assignment
  }
  /* Open Database */
  /**
   * Opens a file stored database
   *
   * @param file A File instance in which the database is stored
   * @returns The Database object
   */
  public static async openFromBlockfile(blockFile: BlockFile): Promise<Database> {
    const result = new Database(blockFile);

    // initialize replication info if not already done
    let replicationInfo = (await blockFile.read(ADDRESS_REPLICATION_INFO, 4)).readInt32LE();
    if (replicationInfo === 0) {
      const replicationInfoBuffer = Buffer.alloc(4);
      replicationInfo = await blockFile.alloc();
      replicationInfoBuffer.writeInt32LE(replicationInfo);
      await blockFile.write(ADDRESS_REPLICATION_INFO, replicationInfoBuffer);
    }
    result.replicationLog = new PersistentArray(blockFile, replicationInfo + OFFSET_REPLICATION_LOG_ADDRESS);
    await result.replicationLog.init();
    result.replicationTerms = new PersistentArray(blockFile, replicationInfo + OFFSET_REPLICATION_TERMS_ADDRESS);
    await result.replicationTerms.init();

    await blockFile.commit();

    await result.loadCollectionAccess();
    await result.loadTransactionID();
    await result.restore();

    await blockFile.commit();

    return result;
  }
  /**
   * Opens a file stored database
   *
   * @param file A File instance in which the database is stored
   * @returns The Database object
   */
  public static async open(file: File): Promise<Database> {
    const blockFile = await PageTableFile.open(file);

    return await Database.openFromBlockfile(blockFile);
  }
  /* Collection-level methods */

  private async createEmptyCollectionPrivate(
    collectionName: string,
    transactionID: number | undefined,
    useDefaultPerms = false,
    permissions: Array<CollectionPermissionSchema> | undefined = undefined,
  ): Promise<void> {
    this.checkTransaction(transactionID);
    if ((await this.getCollectionNamesPrivate()).has(collectionName)) {
      lockRelease(this.methodLock);
      throw new Error(`Collection "${collectionName}" already exists ` + RECOVERABLE_ERROR_KEYWORD);
    }
    this.checkNewCollecitonName(collectionName, transactionID);

    const collectionsBTree = this.getCollectionsBTree();
    const documentBTreeRoot = await this.file.alloc();
    const indexBTreeRoot = await this.file.alloc();
    const embeddingsBucketList = LinkedBucketList.create(this.file, undefined, EMBEDDING_DIM * 4, 7);
    if (transactionID !== TRANSACTION_ID_RESTORE) {
      await this.addCollectionAccess(transactionID as number, FLAGCOLLECTIONNAME);
    }

    let standardCollectionPermissions = '';
    if (useDefaultPerms) {
      standardCollectionPermissions = (
        (await this.getFieldPrivate(
          FLAGCOLLECTIONNAME,
          DEFAULTPERMSFIELDNAME,
          DEFAULTPERMSFIELDNAME,
          transactionID,
        )) as Field
      ).value as string;
    }
    let collectionMetadata: CollectionMetadata;
    if (permissions !== undefined) {
      collectionMetadata = { permissionFlags: permissions };
    } else {
      collectionMetadata = {
        permissionFlags: decompressFlags<CollectionPermissionSchema>(
          bitStringToBuffer(standardCollectionPermissions),
          permissionSchemaKeys,
        ),
      };
    }
    const collectionAddresses = {
      metadata: collectionMetadata,
      virtualAddress1: documentBTreeRoot,
      virtualAddress2: indexBTreeRoot,
      virtualAddress3: NO_HNSW_INDEX, // start without search index
      linkedBucketListBytes: embeddingsBucketList.toBytes(),
    };
    await collectionsBTree.insert(collectionName, collectionAddresses);

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      return;
    }

    await this.addCollectionAccess(transactionID!, collectionName);
    const args: Arguments = [{ type: 0, value: collectionName }];
    const operation: Operation = { function: 'CEC', undoArguments: args, redoArguments: args };
    await this.writeToLog(transactionID!, operation);
    return;
  }
  /**
   * Create empty collections in the database
   *
   * @param collectionName Name of the to be created empty collection
   */
  public async createEmptyCollection(
    collectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
    useDefaultPerms: boolean = false,
  ): Promise<void> {
    this.validateCollectionName(collectionName);
    await lockAcquire(this.methodLock);
    if (userAuth !== undefined) {
      this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.createEmptyCollection.name]);
    }
    await this.createEmptyCollectionPrivate(collectionName, transactionID, useDefaultPerms);
    lockRelease(this.methodLock);
  }
  public async createCollection(collection: Collection, transactionID?: number): Promise<void> {
    const name = collection.name;
    const documents = collection.documents;
    await this.createEmptyCollection(name, transactionID);
    for (const doc of documents) await this.createDocument(doc, name, transactionID);
  }

  private async deleteCollectionPrivate(collectionName: string, transactionID?: number): Promise<void> {
    this.checkCollectionAccess(collectionName, transactionID);

    const collectionsBTree = this.getCollectionsBTree();
    let collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Collection with name "${collectionName}" doesn't exist ` + RECOVERABLE_ERROR_KEYWORD);
    }
    const documentBTreeRoot = collectionAddresses.virtualAddress1;
    const indexBTreeRoot = collectionAddresses.virtualAddress2;
    const HNSWRoot = collectionAddresses.virtualAddress3;
    if (HNSWRoot !== NO_HNSW_INDEX) {
      const index = await HNSWIndex.load(this.file, HNSWRoot);
      await index.clear();
      await this.file.free(HNSWRoot);
    }

    const documentBTree = new BTree<Value, VirtualAddressAndLength>(
      new DocumentBTreeConfig(),
      this.file,
      documentBTreeRoot,
    );

    const docs: [string, Value][][] = [];
    let retrievedFromDocumentBTree = await documentBTree.next();
    while (retrievedFromDocumentBTree !== undefined) {
      const [currentID, currentAddress] = retrievedFromDocumentBTree;
      const docToAdd: [string, Value][] = Array.from(
        (await this.deleteDocumentFromAddress(documentBTree, currentID, collectionName, currentAddress)).document,
      );
      docs.push(docToAdd);
      retrievedFromDocumentBTree = await documentBTree.next(currentID);
    }
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    let retrievedFromIndexBTree = await indexBTree.next();
    while (retrievedFromIndexBTree !== undefined) {
      const [currentName, currentAddress, hint] = retrievedFromIndexBTree;
      await this.deleteFieldBTree(currentAddress);
      // deleteFieldBTree doesn't change indexBTree
      retrievedFromIndexBTree = await indexBTree.next(currentName, hint);
    }
    await this.deleteIndexBTree(indexBTreeRoot);
    collectionAddresses = await collectionsBTree.get(collectionName);
    await collectionsBTree.remove(collectionName);
    const embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses!.linkedBucketListBytes,
    );
    await embeddingsBucketList.clear();

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      return;
    }
    const args: Arguments = [{ type: 1, value: { name: collectionName, documents: docs } }];
    const redoArgs: Arguments = [{ type: 0, value: collectionName }];
    const operation: Operation = { function: 'DC', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
  }

  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(
    collectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    await lockAcquire(this.methodLock);

    if (userAuth !== undefined) {
      this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.deleteCollection.name]);
    }

    await this.deleteCollectionPrivate(collectionName, transactionID);
    lockRelease(this.methodLock);
  }
  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  public async renameCollection(
    oldCollectionName: string,
    newCollectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    this.validateCollectionName(newCollectionName);
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(oldCollectionName, transactionID);
    if (userAuth !== undefined) {
      this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.renameCollection.name]);
    }
    if ((await this.getCollectionNamesPrivate()).has(newCollectionName)) {
      lockRelease(this.methodLock);
      throw Error(`The new collection name "${newCollectionName}" is already occupied! ` + RECOVERABLE_ERROR_KEYWORD);
    }

    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(oldCollectionName);
    if (!collectionAddresses) {
      lockRelease(this.methodLock);
      throw new Error('Collection with this old name does not exist. ' + RECOVERABLE_ERROR_KEYWORD);
    }

    if (this.isCollectionSearchable(oldCollectionName) && !this.isCollectionSearchable(newCollectionName)) {
      // remove all embeddings
      if (collectionAddresses.virtualAddress3 !== NO_HNSW_INDEX) {
        await this.deleteHNSWIndexPrivate(oldCollectionName, transactionID);
        collectionAddresses.virtualAddress3 = NO_HNSW_INDEX;
        // we won't delete index address from all the documents as this would rewrite all the documents in the collection
      }
      const embeddingsBucketList = await LinkedBucketList.fromBytes(
        this.file,
        undefined,
        collectionAddresses.linkedBucketListBytes,
      );
      await embeddingsBucketList.clear();
      collectionAddresses.linkedBucketListBytes = embeddingsBucketList.toBytes();
    }
    if (this.isCollectionSearchable(newCollectionName) && !this.isCollectionSearchable(oldCollectionName)) {
      // remake the collection, everything has to be rewritten anyway to embed the document, and write the embedding address
      // this won't work for huge collections, because memory will be insufficient
      const newCollection = { name: newCollectionName, documents: new Set<Document>() };

      const documentBTree = new BTree<Value, VirtualAddressAndLength>(
        new DocumentBTreeConfig(),
        this.file,
        collectionAddresses.virtualAddress1,
      );
      let documentAddress = await documentBTree.next();
      while (documentAddress !== undefined) {
        const [currentID, currentAddress, hint] = documentAddress;
        const document = await this.addressToDocument(currentAddress);
        newCollection.documents.add(document.document);
        documentAddress = await documentBTree.next(currentID, hint);
      }
      const previousPerms = collectionAddresses.metadata.permissionFlags;
      await this.createEmptyCollectionPrivate(newCollection.name, transactionID, false, previousPerms);
      for (const doc of newCollection.documents)
        await this.createDocumentPrivate(doc, newCollection.name, transactionID);
      await this.deleteCollectionPrivate(oldCollectionName, transactionID);
    } else {
      await collectionsBTree.insert(newCollectionName, collectionAddresses);
      await collectionsBTree.remove(oldCollectionName);
    }

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      lockRelease(this.methodLock);
      return;
    }
    await this.editCollectionAccess(transactionID!, oldCollectionName, newCollectionName);
    const args: Arguments = [
      { type: 0, value: newCollectionName },
      { type: 0, value: oldCollectionName },
    ];
    const redoArgs: Arguments = [
      { type: 0, value: oldCollectionName },
      { type: 0, value: newCollectionName },
    ];
    const operation: Operation = { function: 'RC', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
    lockRelease(this.methodLock);
  }
  /* Document-level methods */
  private async createDocumentPrivate(
    document: Document,
    collectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    this.checkCollectionAccess(collectionName, transactionID);
    const documentID = document.get('id');
    if (documentID === undefined) {
      lockRelease(this.methodLock);
      throw new Error('Document must contain an "id" field. ' + RECOVERABLE_ERROR_KEYWORD);
    }

    let keys = document.keys();
    for (const key of keys) {
      this.validateFieldNameAndValue(key, document.get(key)!);
    }

    const idValue = document.get('id')!;

    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.createDocument.name], BTreeData.metadata.permissionFlags);
    const [documentBTreeRoot, indexBTreeRoot] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];

    const documentBTree = new BTree<Value, VirtualAddressAndLength>(
      new DocumentBTreeConfig(),
      this.file,
      documentBTreeRoot,
    );
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    // Check if document id is unique
    if ((await documentBTree.get(idValue)) !== undefined) {
      lockRelease(this.methodLock);
      throw new Error(
        `A document with the ID "${idValue}" already exists in the collection "${collectionName}", ID should be unique. ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }
    // Store document and update document b-tree
    const documentWithMetadata: DocumentWithMetadata = { document: document };
    await this.addEmbedding(idValue, collectionName, documentWithMetadata); // modifies documentWithMetadata
    const indexData = await this.addToIndex(collectionName, documentWithMetadata); // modifies documentWithMetadata
    const serializedDocument = this.documentToJSON(documentWithMetadata);
    const toWrite = Buffer.from(serializedDocument) as ByteString;
    const maxLength = Math.ceil(toWrite.length / BLOCK_SIZE) * BLOCK_SIZE;
    const documentBlockAddress = await this.file.alloc(maxLength);
    await this.file.write(documentBlockAddress, toWrite);
    await this.addDocumentPointerIndex(indexData, documentBlockAddress, toWrite.length);

    await documentBTree.insert(idValue, {
      virtualAddress: documentBlockAddress,
      length: toWrite.length,
      maxLength: maxLength,
    });
    // Handle traversable fields
    keys = document.keys();
    for (const key of keys) {
      if (!this.isFieldNonTraversable(key)) {
        let fieldBTreeAddress = await indexBTree.get(key);
        // Check if field already exists
        if (fieldBTreeAddress === undefined) {
          fieldBTreeAddress = await this.file.alloc();
          await indexBTree.insert(key, fieldBTreeAddress);
        }
        const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, fieldBTreeAddress);
        // Add field value and document pointer to Field BTree
        const fieldKey: FieldBTreeKey = { value: document.get(key)!, id: idValue };
        await fieldBTree.insert(fieldKey);
      }
    }

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      return;
    }
    const args: Arguments = [
      { type: 0, value: documentID },
      { type: 0, value: collectionName },
    ];
    const redoArgs: Arguments = [
      { type: 2, value: Array.from(document) },
      { type: 0, value: collectionName },
    ];
    const operation: Operation = { function: 'CD', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
  }
  /**
   * Creates a document
   *
   * @param document has field "id" which is unique within the collection
   * @param collectionName if a collection with this name exists, it is added to that collection. If not, a new collection is made.
   */
  public async createDocument(
    document: Document,
    collectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    await lockAcquire(this.methodLock);
    await this.createDocumentPrivate(document, collectionName, transactionID, userAuth);
    lockRelease(this.methodLock);
  }
  /**
   * Deletes a document
   *
   * @param documentID collection has to contain document with this id value
   * @param collectionName collection with this name has to exist
   */
  public async deleteDocument(
    documentID: Value,
    collectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);

    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.deleteDocument.name], BTreeData.metadata.permissionFlags);
    const [documentBTreeRoot, indexBTreeRoot] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    const documentBTree = new BTree<Value, VirtualAddressAndLength>(
      new DocumentBTreeConfig(),
      this.file,
      documentBTreeRoot,
    );
    const documentAddressInFile = await documentBTree.get(documentID);
    if (documentAddressInFile === undefined) {
      lockRelease(this.methodLock);
      throw new Error(
        `Document with ID "${documentID}" does not exist in collection "${collectionName}". ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }
    const documentWithMetadata = await this.deleteDocumentFromAddress(
      documentBTree,
      documentID,
      collectionName,
      documentAddressInFile,
    );
    const keys = documentWithMetadata.document.keys();
    for (const key of keys) {
      if (!this.isFieldNonTraversable(key)) {
        const fieldBTreeAddress = (await indexBTree.get(key)) as VirtualAddress;
        const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, fieldBTreeAddress);
        const fieldBTreeKey: FieldBTreeKey = { id: documentID, value: documentWithMetadata.document.get(key)! };
        await fieldBTree.remove(fieldBTreeKey);
        if (await fieldBTree.isEmpty()) {
          await fieldBTree.free();
          await this.file.free(fieldBTreeAddress);
          await indexBTree.remove(key);
        }
      }
    }

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      lockRelease(this.methodLock);
      return;
    }
    const docToAdd: [string, Value][] = Array.from(documentWithMetadata.document);
    const args: Arguments = [
      { type: 2, value: docToAdd },
      { type: 0, value: collectionName },
    ];
    const redoArgs: Arguments = [
      { type: 0, value: documentID },
      { type: 0, value: collectionName },
    ];
    const operation: Operation = { function: 'DD', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
    lockRelease(this.methodLock);
  }
  /**
   * Add a field to a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentID document with this id has to exist
   * @param field field to add to the document with given id of the given collection
   */
  public async addField(
    collectionName: string,
    documentID: Value,
    field: Field,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);
    this.validateFieldNameAndValue(field.name, field.value);
    if (field.name === 'id') {
      lockRelease(this.methodLock);
      throw new Error(`The field "id" already exists ` + RECOVERABLE_ERROR_KEYWORD);
    }

    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.addField.name], BTreeData.metadata.permissionFlags);
    const [documentBTreeRoot, indexBTreeRoot] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentID);
    if (documentAddressInFile === undefined) {
      lockRelease(this.methodLock);
      throw new Error(
        `Document with id "${documentID}" in Collection with name "${collectionName}" doesn't exist. ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }

    // Load document
    const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
    const document = documentWithMetadata.document;
    if (document.has(field.name)) {
      lockRelease(this.methodLock);
      throw new Error(
        `Document with id "${documentID}" in Collection with name "${collectionName}" already has a Field with name "${field.name}" and value "${document.get(field.name)}" ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }

    document.set(field.name, field.value);
    await this.updateEmbedding(documentID, collectionName, documentWithMetadata, documentAddressInFile);
    const serializedDocument = this.documentToJSON(documentWithMetadata);
    const toWrite = Buffer.from(serializedDocument) as ByteString;
    let newAddress = documentAddressInFile.virtualAddress;
    if (toWrite.length !== documentAddressInFile.length) {
      let newMaxLength = documentAddressInFile.maxLength;
      if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
        newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE) * BLOCK_SIZE;
        // following line already removes in btree
        await this.deleteDocumentFromAddress(documentsBTree, documentID, collectionName, documentAddressInFile, false);
        newAddress = await this.file.alloc(newMaxLength);
      } else await documentsBTree.remove(documentID);
      await documentsBTree.insert(documentID, {
        virtualAddress: newAddress,
        length: toWrite.length,
        maxLength: newMaxLength,
      });
    }
    await this.file.write(newAddress, toWrite);
    await this.updateDocumentIndex(collectionName, documentWithMetadata, newAddress, toWrite.length);

    // Find/Create Field BTree
    if (this.isFieldNonTraversable(field.name)) {
      lockRelease(this.methodLock);
      return;
    }
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(field.name);
    if (fieldBTreeRoot !== undefined) {
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      await fieldBTree.insert({ value: field.value, id: documentID });
    } else {
      const fieldBTreeRoot = await this.file.alloc(VIRTUAL_ADDRESS_LENGTH);
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      await fieldBTree.insert({ value: field.value, id: documentID });
      await indexBTree.insert(field.name, fieldBTreeRoot);
    }

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      lockRelease(this.methodLock);
      return;
    }
    const args: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: documentID },
      { type: 0, value: field.name },
    ];
    const redoArgs: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: documentID },
      { type: 0, value: field },
    ];
    const operation: Operation = { function: 'AF', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
    lockRelease(this.methodLock);
  }
  /**
   * Delete a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentID document with this id has to exist
   * @param fieldName field with this key name has to exist
   */
  public async deleteField(
    collectionName: string,
    documentID: Value,
    fieldName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);
    if (fieldName === 'id') {
      lockRelease(this.methodLock);
      throw new Error(`Field with name "id" cannot be deleted ` + RECOVERABLE_ERROR_KEYWORD);
    }

    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.deleteField.name], BTreeData.metadata.permissionFlags);
    const [documentBTreeRoot, indexBTreeRoot] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentID);
    if (documentAddressInFile === undefined) {
      lockRelease(this.methodLock);
      throw new Error(
        `Document with id "${documentID}" in Collection with name "${collectionName}" doesn't exist. ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }
    const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
    const document = documentWithMetadata.document;

    const valueFromDocument = document.get(fieldName);
    let field: Field;
    if (valueFromDocument !== undefined) {
      const value = document.get(fieldName);
      field = { name: fieldName, value: value! };
      document.delete(fieldName);
      await this.updateEmbedding(documentID, collectionName, documentWithMetadata, documentAddressInFile);
      const serializedDocument = this.documentToJSON(documentWithMetadata);
      const toWrite = Buffer.from(serializedDocument) as ByteString;
      let newAddress = documentAddressInFile.virtualAddress;
      if (toWrite.length !== documentAddressInFile.length) {
        let newMaxLength = documentAddressInFile.maxLength;
        if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
          newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE);
          // following line already removes in btree
          await this.deleteDocumentFromAddress(
            documentsBTree,
            documentID,
            collectionName,
            documentAddressInFile,
            false,
          );
          newAddress = await this.file.alloc(newMaxLength);
        } else await documentsBTree.remove(documentID);
        await documentsBTree.insert(documentID, {
          virtualAddress: newAddress,
          length: toWrite.length,
          maxLength: newMaxLength,
        });
      }
      await this.file.write(newAddress, toWrite);
      await this.updateDocumentIndex(collectionName, documentWithMetadata, newAddress, toWrite.length);
    } else {
      lockRelease(this.methodLock);
      throw new Error(
        `Document with id "${documentID}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    }

    if (this.isFieldNonTraversable(fieldName)) {
      lockRelease(this.methodLock);
      return;
    }
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    /* c8 ignore next unreachable */
    if (fieldBTreeRoot === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    }
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: valueFromDocument, id: documentID });
    if (await fieldBTree.isEmpty()) {
      await fieldBTree.free();
      await this.file.free(fieldBTreeRoot);
      await indexBTree.remove(fieldName);
    }

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      lockRelease(this.methodLock);
      return;
    }
    const args: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: documentID },
      { type: 0, value: field },
    ];
    const redoArgs: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: documentID },
      { type: 0, value: fieldName },
    ];
    const operation: Operation = { function: 'DF', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
    lockRelease(this.methodLock);
  }
  /* Field-level methods */
  /**
   * Change value of a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentID document with this id has to exist
   * @param fieldName field with this name has to exist
   * @param newValue new value of the given field
   */
  public async changeFieldValue(
    collectionName: string,
    documentID: Value,
    fieldName: string,
    newValue: Value,
    transactionID: number | undefined,
    userAuth?: userAuth,
    /* c8 ignore next unreachable */
  ): Promise<void> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);
    this.validateFieldNameAndValue(fieldName, newValue);
    if (fieldName === 'id') {
      lockRelease(this.methodLock);
      throw new Error(`Value of Field with name "id" cannot be changed ` + RECOVERABLE_ERROR_KEYWORD);
    }
    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(
      userAuth,
      FUNCTION_PERMISSIONS[this.changeFieldValue.name],
      BTreeData.metadata.permissionFlags,
    );
    const [documentBTreeRoot, indexBTreeRoot] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentID);
    if (documentAddressInFile === undefined) {
      lockRelease(this.methodLock);
      throw new Error(
        `Document with id "${documentID}" in Collection with name "${collectionName}" doesn't exist. ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }
    const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
    const document = documentWithMetadata.document;

    const valueFromDocument = document.get(fieldName);
    if (valueFromDocument !== undefined) {
      document.set(fieldName, newValue);
      await this.updateEmbedding(documentID, collectionName, documentWithMetadata, documentAddressInFile);
      const serializedDocument = this.documentToJSON(documentWithMetadata);
      const toWrite = Buffer.from(serializedDocument) as ByteString;
      let newAddress = documentAddressInFile.virtualAddress;
      if (toWrite.length !== documentAddressInFile.length) {
        let newMaxLength = documentAddressInFile.maxLength;
        if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
          newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE);
          // following line already removes in btree
          await this.deleteDocumentFromAddress(
            documentsBTree,
            documentID,
            collectionName,
            documentAddressInFile,
            false,
          );
          newAddress = await this.file.alloc(newMaxLength);
        } else await documentsBTree.remove(documentID);
        await documentsBTree.insert(documentID, {
          virtualAddress: newAddress,
          length: toWrite.length,
          maxLength: newMaxLength,
        });
      }
      await this.file.write(newAddress, toWrite);
      await this.updateDocumentIndex(collectionName, documentWithMetadata, newAddress, toWrite.length);
    } else {
      lockRelease(this.methodLock);
      throw new Error(
        `Document with id "${documentID}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    }

    if (this.isFieldNonTraversable(fieldName)) {
      lockRelease(this.methodLock);
      return;
    }
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    /* c8 ignore next unreachable */
    if (fieldBTreeRoot === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    }
    const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: valueFromDocument, id: documentID });
    await fieldBTree.insert({ value: newValue, id: documentID });

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      lockRelease(this.methodLock);
      return;
    }
    const args: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: documentID },
      { type: 0, value: fieldName },
      { type: 0, value: valueFromDocument },
    ];
    const redoArgs: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: documentID },
      { type: 0, value: fieldName },
      { type: 0, value: newValue },
    ];
    const operation: Operation = { function: 'CFV', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
    lockRelease(this.methodLock);
  }
  /**
   * Rename all fields with given field name of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param oldFieldName field with this name has to exist
   * @param newFieldName new name of the given field
   */
  public async renameTraversableFields(
    collectionName: string,
    oldFieldName: string,
    newFieldName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<void> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);

    if (this.isFieldNonTraversable(oldFieldName)) {
      lockRelease(this.methodLock);
      throw new Error(`Given Field is a non-traversable Field ` + RECOVERABLE_ERROR_KEYWORD);
    }
    if (oldFieldName === 'id') {
      lockRelease(this.methodLock);
      throw new Error(`Field "id" cannot be renamed ` + RECOVERABLE_ERROR_KEYWORD);
    }
    if (newFieldName === 'id') {
      lockRelease(this.methodLock);
      throw new Error(`Field cannot be renamed to "id" ` + RECOVERABLE_ERROR_KEYWORD);
    }
    this.validateFieldNameAndValue(newFieldName, 1); // validate just the name early

    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(
      userAuth,
      FUNCTION_PERMISSIONS[this.renameTraversableFields.name],
      BTreeData.metadata.permissionFlags,
    );
    const [documentBTreeRoot, indexBTreeRoot] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(oldFieldName);
    if (fieldBTreeRoot === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Field with name "${oldFieldName}" doesn't exist ` + RECOVERABLE_ERROR_KEYWORD);
    }
    await indexBTree.remove(oldFieldName);
    await indexBTree.insert(newFieldName, fieldBTreeRoot);

    // Change name in all Documents
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    let retrievedFromBTree = await fieldBTree.next();

    while (retrievedFromBTree !== undefined) {
      const keyFromBTree = retrievedFromBTree[0];
      const hint = retrievedFromBTree[2];
      const documentID = keyFromBTree.id;
      retrievedFromBTree = await fieldBTree.next(keyFromBTree, hint);

      // Find document with given id in BTree of all documents
      const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
      const documentAddressInFile = await documentsBTree.get(documentID);
      /* c8 ignore next 2 */
      if (documentAddressInFile === undefined) {
        lockRelease(this.methodLock);
        throw new Error(`Document with id "${documentID}" in Collection with name "${collectionName}" doesn't exist.`);
      }

      // Load document
      const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
      const document = documentWithMetadata.document;

      const valueFromDocument = document.get(oldFieldName);
      if (valueFromDocument !== undefined) {
        document.delete(oldFieldName);
        document.set(newFieldName, valueFromDocument);
        await this.updateEmbedding(documentID, collectionName, documentWithMetadata, documentAddressInFile);
        const serializedDocument = this.documentToJSON(documentWithMetadata);
        const toWrite = Buffer.from(serializedDocument) as ByteString;
        let newAddress = documentAddressInFile.virtualAddress;
        if (toWrite.length !== documentAddressInFile.length) {
          let newMaxLength = documentAddressInFile.maxLength;
          if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
            newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE);
            // following line already removes in btree
            await this.deleteDocumentFromAddress(
              documentsBTree,
              documentID,
              collectionName,
              documentAddressInFile,
              false,
            );
            newAddress = await this.file.alloc(newMaxLength);
          } else await documentsBTree.remove(documentID);
          await documentsBTree.insert(documentID, {
            virtualAddress: newAddress,
            length: toWrite.length,
            maxLength: newMaxLength,
          });
        }
        await this.file.write(newAddress, toWrite);
        await this.updateDocumentIndex(collectionName, documentWithMetadata, newAddress, toWrite.length);
      } /* c8 ignore next 4 unreachable*/ else {
        lockRelease(this.methodLock);
        throw new Error(
          `Document with id "${documentID}" in Collection with name "${collectionName}" doesn't have a Field with name "${oldFieldName}"`,
        );
      }
    }

    // Logging + Permissions
    if (transactionID === TRANSACTION_ID_RESTORE) {
      lockRelease(this.methodLock);
      return;
    }
    const args: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: newFieldName },
      { type: 0, value: oldFieldName },
    ];
    const redoArgs: Arguments = [
      { type: 0, value: collectionName },
      { type: 0, value: oldFieldName },
      { type: 0, value: newFieldName },
    ];
    const operation: Operation = { function: 'RTF', undoArguments: args, redoArguments: redoArgs };
    await this.writeToLog(transactionID!, operation);
    lockRelease(this.methodLock);
  }
  /* c8 ignore next */
  /* Cursor */
  /**
   * Creates a Cursor object to traverse a certain field of a certain collection
   *
   * @param collectionName collection with this name has to exist
   * @param fieldName field name to traverse within documents of the collection
   * @param startValue value from which to start traversing (exclusive) TO DO: change to inclusive
   * @param endValue value where to end traversing (exclusive)
   * @param traversingOrder direction of where to traverse in (true == increasing ; false == decreasing)
   * @returns a Cursor object
   */
  public async createCursor(
    collectionName: string,
    fieldName: string,
    startValue: FieldBTreeKey | undefined,
    endValue: FieldBTreeKey | undefined,
    traversingOrder: boolean | undefined,
    hint: number | undefined,
    inclusive: boolean | undefined,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<Cursor> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);
    if (this.isFieldNonTraversable(fieldName)) {
      lockRelease(this.methodLock);
      throw new Error(`Cursor objects can only be made of traversable Fields ` + RECOVERABLE_ERROR_KEYWORD);
    }

    // Find zero block of the Collection with given name
    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.createCursor.name], BTreeData.metadata.permissionFlags);
    const [_, indexBTreeAddress] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];

    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeAddress);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    if (fieldBTreeRoot === undefined && fieldName === 'id') {
      lockRelease(this.methodLock);
      return new Cursor(
        collectionName,
        null,
        this,
        hint,
        traversingOrder === undefined ? true : traversingOrder,
        startValue,
        endValue,
        inclusive,
      );
    } else if (fieldBTreeRoot === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection ` + RECOVERABLE_ERROR_KEYWORD);
    }
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    lockRelease(this.methodLock);
    return new Cursor(
      collectionName,
      fieldBTree,
      this,
      hint,
      traversingOrder === undefined ? true : traversingOrder,
      startValue,
      endValue,
      inclusive,
    );
  }
  /* Commiting */
  /**
   * Commit the changes made
   */
  public async commit(transactionID: number | undefined): Promise<void> {
    //console.log('Commiting: '+ transactionID);
    await lockAcquire(this.methodLock);
    this.checkTransaction(transactionID);
    if (transactionID !== TRANSACTION_ID_RESTORE) {
      const operation = {
        function: 'commit',
        undoArguments: [] as Arguments,
        redoArguments: [] as Arguments,
      } as Operation;
      await this.writeToLog(transactionID!, operation);
    }
    await this.appendToReplicationLog(transactionID!, await this.getCurrentTerm());
    this.collectionAccess.delete(transactionID!);
    await this.file.commit();
    lockRelease(this.methodLock);
    return;
  }
  /* Getters */
  /**
   * Get a representation of the whole DataBase
   *
   * @returns a set of collections
   */
  public async getDatabase(
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<Map<string, Set<Document>>> {
    await lockAcquire(this.methodLock);
    this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.getDatabase.name]);
    const collectionNames = await this.getCollectionNamesPrivate();
    for (const name of collectionNames) this.checkCollectionAccess(name, transactionID);

    const result = new Map<string, Set<Document>>();
    const collectionsBTree = this.getCollectionsBTree();
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      const collectionName = collectionKeyValue[0];
      const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, collectionKeyValue[1].virtualAddress1);
      const documents = new Set<Document>();
      let documentKeyValue = await documentBTree.next();
      while (documentKeyValue !== undefined) {
        documents.add((await this.addressToDocument(documentKeyValue[1])).document);
        const hint = documentKeyValue[2];
        documentKeyValue = await documentBTree.next(documentKeyValue[0], hint);
      }
      result.set(collectionName, documents);
      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    lockRelease(this.methodLock);
    return result;
  }
  /**
   * Get a representation of a given collection
   *
   * @param collectionName name of the collection
   * @returns the collection with the given name, or undefined of it doesn't exist
   */
  public async getCollection(
    collectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<Collection | undefined> {
    await lockAcquire(this.methodLock);
    const names = await this.getCollectionNamesPrivate();
    if (!names.has(collectionName)) {
      lockRelease(this.methodLock);
      return undefined;
    }
    this.checkCollectionAccess(collectionName, transactionID);

    const documentBTree = await this.getDocumentBTree(
      collectionName,
      FUNCTION_PERMISSIONS[this.getCollection.name],
      userAuth,
    );
    if (documentBTree === undefined) {
      lockRelease(this.methodLock);
      return undefined;
    }
    const documents = [];
    let documentKeyValue = await documentBTree.next();
    while (documentKeyValue !== undefined) {
      documents.push((await this.addressToDocument(documentKeyValue[1])).document);
      const hint = documentKeyValue[2];
      documentKeyValue = await documentBTree.next(documentKeyValue[0], hint);
    }
    const documentSet = new Set(await Promise.all(documents));
    lockRelease(this.methodLock);
    return { name: collectionName, documents: documentSet };
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentID id of the document
   * @param collectionName collection name, throws if this collection doesn't exist
   * @returns a document with the given id or undefined if it doesn't exist
   */
  public async getDocument(
    documentID: Value,
    collectionName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<Document | undefined> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);

    const documentBTree = await this.getDocumentBTree(
      collectionName,
      FUNCTION_PERMISSIONS[this.getDocument.name],
      userAuth,
    );
    if (documentBTree === undefined) {
      lockRelease(this.methodLock);
      throw new Error("Collection with given name doesn't exist " + RECOVERABLE_ERROR_KEYWORD);
    }
    const documentKeyValue = await documentBTree.get(documentID);
    if (documentKeyValue === undefined) {
      lockRelease(this.methodLock);
      return undefined;
    }
    const document = await this.addressToDocument(documentKeyValue);
    lockRelease(this.methodLock);
    return document.document;
  }
  async getDocumentPrivate(
    documentID: Value,
    collectionName: string,
    userAuth?: userAuth,
  ): Promise<Document | undefined> {
    const documentBTree = await this.getDocumentBTree(
      collectionName,
      FUNCTION_PERMISSIONS[this.getDocument.name],
      userAuth,
    );
    if (documentBTree === undefined) {
      lockRelease(this.methodLock);
      throw new Error("Collection with given name doesn't exist " + RECOVERABLE_ERROR_KEYWORD);
    }
    const documentKeyValue = await documentBTree.get(documentID);
    if (documentKeyValue === undefined) {
      return undefined;
    }
    const document = await this.addressToDocument(documentKeyValue);
    return document.document;
  }
  /**
   * Get a value of a given field of a given document in a given collection
   *
   * @param collectionName collection name, throws if this collection doesn't exist
   * @param documentID document id, throws if this document doesn't exist
   * @param fieldName field name
   * @returns the Field with fieldName, or undefined if the field doesn't exist within document
   */
  public async getField(
    collectionName: string,
    documentID: Value,
    fieldName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<Field | undefined> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);

    const doc = await this.getDocumentPrivate(documentID, collectionName, userAuth);
    /* c8 ignore next unreachable */
    if (doc === undefined) {
      lockRelease(this.methodLock);
      throw new Error("Document with given name doesn't exist " + RECOVERABLE_ERROR_KEYWORD);
    }
    const value = doc.get(fieldName);
    if (value !== undefined) {
      lockRelease(this.methodLock);
      return { name: fieldName, value: value } as Field;
    }
    lockRelease(this.methodLock);
    return undefined;
  }
  async getFieldPrivate(
    collectionName: string,
    documentID: Value,
    fieldName: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<Field | undefined> {
    this.checkCollectionAccess(collectionName, transactionID);

    const doc = await this.getDocumentPrivate(documentID, collectionName, userAuth);
    /* c8 ignore next unreachable */
    if (doc === undefined) {
      lockRelease(this.methodLock);
      throw new Error("Document with given name doesn't exist " + RECOVERABLE_ERROR_KEYWORD);
    }
    const value = doc.get(fieldName);
    if (value !== undefined) {
      return { name: fieldName, value: value } as Field;
    }
    return undefined;
  }
  /**
   * Get a value of a given field of a given document
   * @param document document
   * @param fieldName field with this name has to exist
   * @returns a Field
   */
  public static getFieldOfDocument(document: Document, fieldName: string): Field {
    const value = document.get(fieldName);
    if (value !== undefined) return { name: fieldName, value: value } as Field;
    throw new Error(`Field with name "${fieldName}" doesn't exist ` + RECOVERABLE_ERROR_KEYWORD);
  }
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(userAuth?: userAuth): Promise<Set<string>> {
    await lockAcquire(this.methodLock);
    this.checkPermission(userAuth, FUNCTION_PERMISSIONS[this.getCollectionNames.name]);
    const result = new Set<string>();
    const collectionsBTree = this.getCollectionsBTree();
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      if (collectionKeyValue[0] !== USERCOLLECTIONNAME && collectionKeyValue[0] !== FLAGCOLLECTIONNAME)
        result.add(collectionKeyValue[0]);
      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    lockRelease(this.methodLock);
    return result;
  }
  /**
   * Function to use when the server is started to set up the database with User collection or Flag collection if they dont exist yet
   * @returns true if the collections USERCOLLECTIONNAME and FLAGCOLLECTIONNAME exist
   */
  public async userOrFlagCollectionsExist(): Promise<boolean> {
    await lockAcquire(this.methodLock);
    const collectionsBTree = this.getCollectionsBTree();
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      if (collectionKeyValue[0] === USERCOLLECTIONNAME || collectionKeyValue[0] === FLAGCOLLECTIONNAME) {
        lockRelease(this.methodLock);
        return true;
      }
      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    lockRelease(this.methodLock);
    return false;
  }

  private async getCollectionNamesPrivate(): Promise<Set<string>> {
    const result = new Set<string>();
    const collectionsBTree = this.getCollectionsBTree();
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      result.add(collectionKeyValue[0]);
      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    return result;
  }
  /* Visualize */
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  /* c8 ignore start */
  public async visualizeBTrees(transactionID: number | undefined): Promise<string> {
    this.checkTransaction(transactionID);
    await lockAcquire(this.methodLock); // ??? Q: Should this method be locked ???

    let result = ``;
    const collectionsBTree = this.getCollectionsBTree();
    result += `Collection BTree\n`;
    result += await collectionsBTree.visualize();
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      const collectionName = collectionKeyValue[0];

      const indexBTreeRoot = collectionKeyValue[1].virtualAddress2;
      const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
      result += `Index BTree of Collection "${collectionName}"\n`;
      result += await indexBTree.visualize();
      const documentBTreeRoot = collectionKeyValue[1].virtualAddress1;
      const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
      result += `Document BTree of Collection "${collectionName}"\n`;
      result += await documentBTree.visualize();

      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    lockRelease(this.methodLock);
    return result;
  }
  /* c8 ignore end */
  /* Private methods - BTree helper functions */
  /**
   * Delete a BTree of a traversable Field
   * @param root of FieldBTree that has to be deleted
   */
  private async deleteFieldBTree(root: VirtualAddress) {
    const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, root);
    await this.deleteBTree(fieldBTree);
    await this.file.free(root);
  }
  /**
   * Delete an index BTree containing all traversable Fields of the Collection
   * @param root of IndexBTree that has to be deleted
   */
  private async deleteIndexBTree(root: VirtualAddress) {
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, root);
    await this.deleteBTree(indexBTree);
    await this.file.free(root);
  }
  /**
   * Deletes all entries from BTree and frees it, note that the location block is not freed
   * @param BTree The BTree to delete
   */
  private async deleteBTree<Key, Value>(BTree: BTree<Key, Value>) {
    let retrievedFromBTree = await BTree.next();
    while (retrievedFromBTree !== undefined) {
      const currentToRemove = retrievedFromBTree[0];
      await BTree.remove(currentToRemove);
      const hint = retrievedFromBTree[2];
      retrievedFromBTree = await BTree.next(currentToRemove, hint);
    }
    if (!(await BTree.isEmpty())) {
      lockRelease(this.methodLock);
      throw new Error("This shouldn't be possible");
    }
    await BTree.free();
  }
  /**
   * @param collectionName name of the Collection whereof Document BTree & index BTree root have to be returned
   * @returns [root of BTree of Documents, root of index BTree of all traversable Fields of the Collection]
   */

  private async getDocumentBTreeRootAndIndexBTreeRoot(collectionName: string) {
    const collectionsBTree = this.getCollectionsBTree();
    await collectionsBTree.visualize();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      /* c8 ignore next */
      throw new Error(`Collection with name "${collectionName}" doesn't exist.` + RECOVERABLE_ERROR_KEYWORD);
    }
    return collectionAddresses;
  }

  public async publicGetDocumentBTreeRootAndIndexBTreeRoot(collectionName: string) {
    await lockAcquire(this.methodLock);
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      /* c8 ignore next */
      throw new Error(`Collection with name "${collectionName}" doesn't exist.` + RECOVERABLE_ERROR_KEYWORD);
    }
    lockRelease(this.methodLock);
    return collectionAddresses;
  }

  /**
   *
   * @param collectionName name of collection
   * @returns BTree of collection with given name or undefined if it doesn't exist
   */

  private async getDocumentBTree(
    collectionName: string,
    permission?: keyof CollectionPermissionSchema | 'admin',
    userAuth?: userAuth,
  ): Promise<BTree<Value, VirtualAddressAndLength> | undefined> {
    const collectionsBTree = new BTree(new StringTripleVALBLConfig(), this.file, ADDRESS_COLLECTION_BTREE);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (permission !== undefined) {
      this.checkPermission(userAuth, permission, collectionAddresses?.metadata.permissionFlags);
    }
    if (collectionAddresses === undefined) {
      return undefined;
    }
    const documentsBTreeAddress = collectionAddresses.virtualAddress1;

    const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, documentsBTreeAddress);
    return documentBTree;
  }
  /* Private methods - Document helper functions */
  private documentToJSON(document: DocumentWithMetadata): string {
    const json = {
      document: [...document.document],
      embeddingAddress: document.embeddingAddress,
      indexAddress: document.indexAddress,
    };
    return JSON.stringify(json);
  }
  /**
   *
   * @param documentAddress Address of the document, has to be block aligned with current implementation
   */
  private async addressToDocument(serializedDocument: VirtualAddressAndLength): Promise<DocumentWithMetadata> {
    if (serializedDocument.length <= 0) {
      lockRelease(this.methodLock);
      throw new Error('Invalid document format: Length cannot be less than or equal to zero');
    }

    const buffer = await this.file.read(serializedDocument.virtualAddress, serializedDocument.length);

    const sector = buffer.toString(undefined, 0, serializedDocument.length);
    const json = JSON.parse(sector) as Omit<DocumentWithMetadata, 'document'> & { document: [string, Value][] };
    const document = new Map<string, Value>(json.document) as Document;
    const result = {
      document: document,
      embeddingAddress: json.embeddingAddress,
      indexAddress: json.indexAddress,
    };
    return result;
  }
  /**
   * Delete a Document from a given address
   * @param documentBTree Document BTree
   * @param documentID Id of the Document to be deleted
   * @param collectionName Name of the Collection wherein the Document is located
   * @param documentAddressInFile Address of the Document in the file
   * @returns the deleted Document
   */
  private async deleteDocumentFromAddress(
    documentBTree: BTree<Value, VirtualAddressAndLength>,
    documentID: Value,
    collectionName: string,
    serializedDocument: VirtualAddressAndLength,
    removeEmbedding = true,
  ): Promise<DocumentWithMetadata> {
    if (serializedDocument === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`documentAddressInFile is undefined.`);
    }
    // Load document
    const document = await this.addressToDocument(serializedDocument);
    if (removeEmbedding) await this.removeEmbedding(documentID, collectionName, document);

    await this.file.free(serializedDocument.virtualAddress, serializedDocument.maxLength);
    await documentBTree.remove(documentID);
    return document;
  }
  /* Private methods - Validate input */
  private validateCollectionName(name: string): void {
    if (name.length === 0) {
      lockRelease(this.methodLock);
      throw new Error(`Invalid collection name. Must be non-empty. Received "" ` + RECOVERABLE_ERROR_KEYWORD);
    }
    if (name.length > MAXIMUM_LENGTH_COLLECTION_NAME) {
      lockRelease(this.methodLock);
      throw new Error(
        `Invalid collection name. Must be less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters. Received "${name}" ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }
  }
  private validateFieldNameAndValue(name: string, value: Value): void {
    if (name.length === 0) {
      lockRelease(this.methodLock);
      throw new Error(`Invalid field name. Must be non-empty. Received "" ` + RECOVERABLE_ERROR_KEYWORD);
    }
    if (name.length > MAXIMUM_LENGTH_FIELD_NAME) {
      lockRelease(this.methodLock);
      throw new Error(
        `Invalid collection name. Must be less than ${MAXIMUM_LENGTH_FIELD_NAME} characters. Received "${name}" ` +
          RECOVERABLE_ERROR_KEYWORD,
      );
    }

    if (typeof value === 'string') {
      if (!this.isFieldNonTraversable(name) && value.length > MAXIMUM_LENGTH_FIELD_VALUE) {
        lockRelease(this.methodLock);
        throw new Error(
          `Traversable field value too large (${value.length} > ${MAXIMUM_LENGTH_FIELD_VALUE}). Consider making the field non-traversible. Received "${value}" ` +
            RECOVERABLE_ERROR_KEYWORD,
        );
      }
      if (value.length === 0) {
        lockRelease(this.methodLock);
        throw new Error(`Field value empty. Received "" ` + RECOVERABLE_ERROR_KEYWORD);
      }
    }
  }
  private isFieldNonTraversable(name: string): boolean {
    return name.startsWith('_');
  }

  // -----------------------------------------------------------------------------------------------------------------------
  // Vector Database
  // -----------------------------------------------------------------------------------------------------------------------

  private isCollectionSearchable(name: string): boolean {
    return name.startsWith('!');
  }
  /**
   * Adds embedding of document to the Vector Database, if document is too large adds multiple embeddings,
   * if embedding already exists it returns an error
   *
   * @param documentID Id of document to add embedding for
   * @param collectionName Collection of document to add embedding for
   * @param document document to add embedding to (it will get mutated)
   */
  private async addEmbedding(
    documentID: Value,
    collectionName: string,
    document: DocumentWithMetadata,
  ): Promise<DocumentWithMetadata> {
    if (!this.isCollectionSearchable(collectionName)) return document;
    if (document.embeddingAddress) {
      lockRelease(this.methodLock);
      throw new Error(`Document ${collectionName}/${documentID} already embedded`);
    }
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    }
    const embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses.linkedBucketListBytes,
    );

    const embedding = makeRawDBChunk(await embed1(JSON.stringify([...document.document])));
    const embeddingAddress = await embeddingsBucketList.insert(embedding);
    document.embeddingAddress = embeddingAddress;

    collectionAddresses.linkedBucketListBytes = embeddingsBucketList.toBytes();
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);
    return document;
  }

  /**
   * Should only be called after addEmbedding, adds to index if index exists.
   *
   * @param collectionName Name of collection
   * @param document Document to add
   * @param documentAddress Address of document
   * @param documentLength Length of document
   */
  private async addToIndex(
    collectionName: string,
    document: DocumentWithMetadata,
  ): Promise<{ index: HNSWIndex; bottomAddressInIndex: VirtualAddress } | undefined> {
    const index = await this.getCollectionIndex(collectionName);
    if (index === undefined) {
      return;
    }
    const embeddingAddress = document.embeddingAddress!;
    const res = await index.insert(embeddingAddress[0]);
    document.indexAddress = [res.addressInIndex, res.layerNumber];
    await index.save();
    return { index: index, bottomAddressInIndex: res.bottomAddressInIndex };
  }

  private async getCollectionIndex(collectionName: string): Promise<HNSWIndex | undefined> {
    if (!this.isCollectionSearchable(collectionName)) return;
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      return;
    }
    if (collectionAddresses.virtualAddress3 === NO_HNSW_INDEX) {
      return;
    }
    return HNSWIndex.load(this.file, collectionAddresses.virtualAddress3);
  }

  private async updateDocumentIndex(
    collectionName: string,
    documentWithMetadata: DocumentWithMetadata,
    documentAddress: VirtualAddress,
    documentLength: number,
  ): Promise<void> {
    const index = await this.getCollectionIndex(collectionName);
    if (index === undefined) {
      return;
    }
    const bottomAddressInIndex = await index.getLowestNode(
      documentWithMetadata.indexAddress![0],
      documentWithMetadata.indexAddress![1],
    );
    return this.addDocumentPointerIndex(
      { index: index, bottomAddressInIndex: bottomAddressInIndex },
      documentAddress,
      documentLength,
    );
  }

  private async addDocumentPointerIndex(
    indexData: { index: HNSWIndex; bottomAddressInIndex: VirtualAddress } | undefined,
    documentAddress: VirtualAddress,
    documentLength: number,
  ): Promise<void> {
    if (indexData === undefined) {
      return;
    }
    await indexData.index.addDocumentLength(indexData.bottomAddressInIndex, documentAddress, documentLength);
  }

  /**
   * Changes embedding of document, if document is too large adds multiple embeddings
   *
   * @param documentID Id of document to add embedding for
   * @param collectionName Collection of document to add embedding for
   */
  private async updateEmbedding(
    documentID: Value,
    collectionName: string,
    document: DocumentWithMetadata,
    documentAddress: VirtualAddressAndLength,
  ): Promise<DocumentWithMetadata> {
    if (!this.isCollectionSearchable(collectionName)) return document;
    if (document.embeddingAddress === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Document ${collectionName}/${documentID} not yet embedded`);
    }
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    }
    const embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses.linkedBucketListBytes,
    );

    await embeddingsBucketList.remove(document.embeddingAddress);

    const embedding = makeRawDBChunk(await embed1(JSON.stringify([...document.document])));
    const address = await embeddingsBucketList.insert(embedding);
    document.embeddingAddress = address;

    collectionAddresses.linkedBucketListBytes = embeddingsBucketList.toBytes();
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);
    if (collectionAddresses.virtualAddress3 !== NO_HNSW_INDEX && document.indexAddress !== undefined) {
      const index = await HNSWIndex.load(this.file, collectionAddresses.virtualAddress3);
      await index.remove(document.indexAddress[0], document.indexAddress[1]);
      const indexAddress = await index.insert(
        document.embeddingAddress[0],
        documentAddress.virtualAddress,
        documentAddress.length,
      );
      await index.save();
      document.indexAddress = [indexAddress.addressInIndex, indexAddress.layerNumber];
    }
    return document;
  }

  /**
   * Removes embedding of document from the Vector Database
   *
   * @param documentID Id of document to add embedding for
   * @param collectionName Collection of document to add embedding for
   * @param embedding The embedding
   */
  private async removeEmbedding(
    documentID: Value,
    collectionName: string,
    document: DocumentWithMetadata,
  ): Promise<void> {
    if (!this.isCollectionSearchable(collectionName)) return;
    if (document.embeddingAddress === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Document ${collectionName}/${documentID} wasn't embedded`);
    }
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    }
    if (collectionAddresses.virtualAddress3 !== NO_HNSW_INDEX && document.indexAddress !== undefined) {
      const index = await HNSWIndex.load(this.file, collectionAddresses.virtualAddress3);
      await index.remove(document.indexAddress[0], document.indexAddress[1]);
      await index.save();
      document.indexAddress = undefined;
    }
    const embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses.linkedBucketListBytes,
    );

    await embeddingsBucketList.remove(document.embeddingAddress);

    collectionAddresses.linkedBucketListBytes = embeddingsBucketList.toBytes();
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);
  }

  /**
   * Returns an embedding or undefined if the document doesn't have an embedding
   *
   * @param documentID Id of document to get embedding for
   * @param collectionName Collection of document
   */
  private async getEmbedding(document: DocumentWithMetadata): Promise<Embedding | undefined> {
    if (document.embeddingAddress === undefined) return undefined;
    return (await this.file.read(document.embeddingAddress[0], EMBEDDING_DIM * 4)) as Embedding;
  }

  /**
   * Searches with the index through the collection
   *
   * @param index The HNSWIndex
   * @param queryEmb Embedding of the query
   * @returns The top 5 results
   */
  private async searchWithHNSWIndex(index: HNSWIndex, queryEmb: Embedding): Promise<Document[]> {
    const [documentLengths, _] = await index.getNearestNeighbors(queryEmb, 5, 20);
    const result = new Array<Document>(documentLengths.length);
    for (let i = 0; i < documentLengths.length; i++) {
      const serializedDocument = {
        virtualAddress: documentLengths[i].documentPointer,
        length: documentLengths[i].documentLength,
        maxLength: -1, // unused
      };
      result[i] = (await this.addressToDocument(serializedDocument)).document;
    }
    return result;
  }

  /**
   * Does a linear search through the whole collection
   *
   * @param collectionName Name of collection to search on
   * @param queryEmb Embedding of query
   * @returns Top 5 results
   */
  private async searchLinear(collectionName: string, queryEmb: Embedding): Promise<Document[]> {
    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const [documentBTreeRoot, _indexBTreeRoot] = [BTreeData.virtualAddress1, BTreeData.virtualAddress2];
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    let res = await documentsBTree.next();
    const matches: [number, Document][] = [];
    while (res !== undefined) {
      const document = await this.addressToDocument(res[1]);
      const emb = await this.getEmbedding(document);
      if (emb !== undefined) {
        const score = Layer.calculateCosineSimilarity(emb, queryEmb);
        matches.push([score, document.document]);
      }
      res = await documentsBTree.next(res[0], res[2]);
    }
    matches.sort((a, b) => b[0] - a[0]);
    return matches.slice(0, Math.min(5, matches.length)).map((a) => a[1]);
  }

  /**
   * Searches with index if present, otherwise does linear search
   *
   * @param collectionName Name of collection
   * @param query The search query
   * @param transactionID
   * @returns The top 5 collection
   */
  public async search(
    collectionName: string,
    query: string,
    transactionID: number | undefined,
    userAuth?: userAuth,
  ): Promise<Document[]> {
    await lockAcquire(this.methodLock);
    const collectionAddresses = await this.getCollectionsBTree().get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Collection name ${collectionName} does not exist ${RECOVERABLE_ERROR_KEYWORD}`);
    }
    const BTreeData = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    this.checkPermission(
      userAuth,
      FUNCTION_PERMISSIONS[this.getCollectionNames.name],
      BTreeData.metadata.permissionFlags,
    );
    this.checkCollectionAccess(collectionName, transactionID);
    const queryEmb = makeRawDBChunk(await embed1(query));
    let res;
    if (collectionAddresses.virtualAddress3 !== NO_HNSW_INDEX) {
      const index = await HNSWIndex.load(this.file, collectionAddresses.virtualAddress3);
      res = await this.searchWithHNSWIndex(index, queryEmb);
    } else {
      res = await this.searchLinear(collectionName, queryEmb);
    }
    lockRelease(this.methodLock);
    return res;
  }

  private async deleteHNSWIndexPrivate(collectionName: string, transactionID: number | undefined): Promise<void> {
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Collection with name "${collectionName}" doesn't exist ` + RECOVERABLE_ERROR_KEYWORD);
    }
    this.checkCollectionAccess(collectionName, transactionID);
    if (collectionAddresses.virtualAddress3 === NO_HNSW_INDEX) {
      return;
    }
    const index = await HNSWIndex.load(this.file, collectionAddresses.virtualAddress3);
    await index.clear();
    await this.file.free(collectionAddresses.virtualAddress3);
    collectionAddresses.virtualAddress3 = NO_HNSW_INDEX;
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);

    if (transactionID === TRANSACTION_ID_RESTORE) {
      return;
    }
    const args: Arguments = [{ type: 0, value: collectionName }];
    const operation: Operation = { function: 'DI', undoArguments: args, redoArguments: args };
    await this.writeToLog(transactionID!, operation);
  }

  /**
   * Removes the index for the collection, if no index was present, does nothing.
   *
   * @param collectionName Name of the collection to remove the HNSWIndex for
   * @param transactionID
   */
  public async deleteHNSWIndex(collectionName: string, transactionID: number | undefined): Promise<void> {
    await lockAcquire(this.methodLock);
    await this.deleteHNSWIndexPrivate(collectionName, transactionID);
    lockRelease(this.methodLock);
  }

  private async addDocumentToIndex(
    documentsBTree: BTree<Value, VirtualAddressAndLength>,
    documentID: Value,
    collectionName: string,
    address: VirtualAddressAndLength,
    index: HNSWIndex,
  ): Promise<void> {
    const documentWithMetadata = await this.addressToDocument(address);
    const indexData = await index.insert(documentWithMetadata.embeddingAddress![0]);
    documentWithMetadata.indexAddress = [indexData.addressInIndex, indexData.layerNumber];
    const serializedDocument = this.documentToJSON(documentWithMetadata);
    const toWrite = Buffer.from(serializedDocument) as ByteString;
    let newAddress = address.virtualAddress;
    if (toWrite.length !== address.length) {
      let newMaxLength = address.maxLength;
      if (Math.ceil(toWrite.length / BLOCK_SIZE) !== address.maxLength / BLOCK_SIZE) {
        newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE) * BLOCK_SIZE;
        // following line already removes in btree
        await this.deleteDocumentFromAddress(documentsBTree, documentID, collectionName, address, false);
        newAddress = await this.file.alloc(newMaxLength);
      } else await documentsBTree.remove(documentID);
      await documentsBTree.insert(documentID, {
        virtualAddress: newAddress,
        length: toWrite.length,
        maxLength: newMaxLength,
      });
    }
    await this.file.write(newAddress, toWrite);
    await this.addDocumentPointerIndex(
      { index: index, bottomAddressInIndex: indexData.bottomAddressInIndex },
      newAddress,
      toWrite.length,
    );
    address.length = toWrite.length;
  }

  /**
   * @param collectionName Name of collection
   * @param transactionID
   * @returns If collection has index (true) or not (false) or if collection is not searchable (undefined)
   *
   */
  public async hasHNSWIndex(collectionName: string, transactionID: number | undefined): Promise<boolean | undefined> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);
    const boole = !this.isCollectionSearchable(collectionName);
    if (boole) {
      lockRelease(this.methodLock);
      return undefined;
    }
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      return false;
    }
    lockRelease(this.methodLock);
    return collectionAddresses.virtualAddress3 !== NO_HNSW_INDEX;
  }

  /**
   * This will go through every document in the collection, and add the embedding to the search index.
   *
   * @param collectionName Name of the collection to build an index for
   * @param transactionID Transaction ID
   */
  public async buildHNSWIndex(collectionName: string, transactionID: number | undefined): Promise<void> {
    await lockAcquire(this.methodLock);
    this.checkCollectionAccess(collectionName, transactionID);

    if (!this.isCollectionSearchable(collectionName)) {
      lockRelease(this.methodLock);
      throw new Error(`Collection "${collectionName}" isn't searchable ` + RECOVERABLE_ERROR_KEYWORD);
    }
    const collectionsBTree = this.getCollectionsBTree();
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      lockRelease(this.methodLock);
      throw new Error(`Collection with name "${collectionName}" doesn't exist ` + RECOVERABLE_ERROR_KEYWORD);
    }
    if (collectionAddresses.virtualAddress3 !== NO_HNSW_INDEX) {
      lockRelease(this.methodLock);
      throw new Error(`Collection with name "${collectionName}" already has a HNSW index ` + RECOVERABLE_ERROR_KEYWORD);
    }
    const indexAddress = await this.file.alloc(HNSWIndex.lengthInBytes);
    const index = HNSWIndex.create(this.file, indexAddress);

    // we will loop through the whole BTree
    const documentBTree = (await this.getDocumentBTree(collectionName))!;
    let document = await documentBTree.next(); // we assume every document is embedded
    while (document !== undefined) {
      // suboptimal, we have to read whole document here
      const [id, address, hint] = document;
      await this.addDocumentToIndex(documentBTree, id, collectionName, address, index);
      document = await documentBTree.next(id, hint);
    }
    await index.save();

    await collectionsBTree.remove(collectionName);
    collectionAddresses.virtualAddress3 = indexAddress;
    await collectionsBTree.insert(collectionName, collectionAddresses);

    if (transactionID === TRANSACTION_ID_RESTORE) {
      lockRelease(this.methodLock);
      return;
    }
    const args: Arguments = [{ type: 0, value: collectionName }];
    const operation: Operation = { function: 'BI', undoArguments: args, redoArguments: args };
    await this.writeToLog(transactionID!, operation);
    lockRelease(this.methodLock);
  }

  /* Locking + logging functions */
  /**
   * Start a transaction
   * @returns the transaction ID or undefined if another user is already active
   */
  public async startTransaction(collectionNames: Set<string>): Promise<number | undefined> {
    //console.log('Starting transaction: ' + this.transactionID);
    await lockAcquire(this.startTransactionLock);
    await this.loadTransactionID();

    await this.acquireCollectionAccess(this.transactionID, collectionNames);
    if (this.transactionID >= 2 ** 31 - 1) this.transactionID = 0; // Assumption: by the time transactionID 2^31 - 1 is issued, transaction with ID 0 is free again
    this.transactionID++;
    await this.storeTransactionID(this.transactionID);
    lockRelease(this.startTransactionLock);
    return this.transactionID - 1;
  }
  /**
   * Throws an error if the given transaction ID is wrong OR if it is outdated OR if there is no transaction active
   * @param transactionID the ID that will be checked
   */
  checkTransaction(transactionID: number | undefined): void {
    if (transactionID === undefined) {
      lockRelease(this.methodLock);
      throw new Error('Transaction ID cannot be undefined' + RECOVERABLE_ERROR_KEYWORD);
    }
    if (transactionID === TRANSACTION_ID_RESTORE) return; // Transaction ID reserved for restoring the database
    if (!this.collectionAccess.has(transactionID)) {
      lockRelease(this.methodLock);
      throw new Error(`Transaction with ID ${transactionID} is not valid` + RECOVERABLE_ERROR_KEYWORD);
    }
  }
  private getCollectionsBTree(): BTree<string, TripleVirtualAddressLBL> {
    return new BTree<string, TripleVirtualAddressLBL>(
      new StringTripleVALBLConfig(),
      this.file,
      ADDRESS_COLLECTION_BTREE,
    );
  }
  /**
   * Write operation to log
   * @param transactionID ID of the transaction that performs the operation
   * @param operation the operation performed
   * @param btreeEntry optional argument, value from LogBTree associated with the key transactionID
   */
  private async writeToLog(
    transactionID: number,
    operation: Operation,
    btreeEntry?: FatPointerAndCollectionList,
  ): Promise<void> {
    let btreeValue;
    let log: Log;
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    if (btreeEntry === undefined) {
      btreeValue = await logBTree.get(transactionID);
      if (btreeValue === undefined) {
        lockRelease(this.methodLock);
        throw new Error(`Illegal transaction ID: ${transactionID}`);
      }
    } else btreeValue = btreeEntry;

    await logBTree.remove(transactionID);
    const logAddress = btreeValue.pointer.virtualAddress;
    if (btreeValue.pointer.length === 0) log = [operation];
    else {
      const buffer = await this.file.read(logAddress, btreeValue.pointer.length);
      const sector = buffer.toString(undefined, 0, btreeValue.pointer.length);
      log = JSON.parse(sector) as Log;
      log.push(operation);
    }

    const serializedLog = JSON.stringify(log);
    const toWrite = Buffer.from(serializedLog) as ByteString;
    const newLength = toWrite.length;
    const newMaxLength = Math.ceil(newLength / BLOCK_SIZE) * BLOCK_SIZE;
    let newAddress;
    if (newMaxLength !== btreeValue.pointer.maxLength) {
      newAddress = await this.file.alloc(newMaxLength);
      await this.file.free(btreeValue.pointer.virtualAddress, btreeValue.pointer.maxLength);
    } else newAddress = btreeValue.pointer.virtualAddress;

    await this.file.write(newAddress, toWrite);
    await logBTree.insert(transactionID, {
      pointer: { virtualAddress: newAddress, length: newLength, maxLength: newMaxLength },
      collections: btreeValue.collections,
    });
  }
  /**
   * Clear uncommitted transaction from log
   */
  private async clearLog(): Promise<void> {
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    let btreeValue = await logBTree.next();
    while (btreeValue !== undefined) {
      const buffer = await this.file.read(btreeValue[1].pointer.virtualAddress, btreeValue[1].pointer.length);
      const sector = buffer.toString(undefined, 0, btreeValue[1].pointer.length);
      const log = JSON.parse(sector) as Log;
      if (log.length > 0 && log.pop()!.function === 'commit') {
        btreeValue = await logBTree.next(btreeValue[0], btreeValue[2]);
        continue;
      }
      await this.file.free(btreeValue[1].pointer.virtualAddress, btreeValue[1].pointer.length);
      await logBTree.remove(btreeValue[0]);
      this.collectionAccess.delete(btreeValue[0]);

      btreeValue = await logBTree.next(btreeValue[0]); // no hint after deletion
    }
  }
  /**
   * Load log of transaction with given transactionID from file
   * @param transactionID the ID of the transction of which the log needs to be loaded
   * @param fatPointer optional argument, pointer from the value from LogBTree associated with the key transactionID
   * @returns
   */
  private async loadLog(transactionID: number, fatPointer?: VirtualAddressAndLength): Promise<Log> {
    let pointer: VirtualAddress;
    let length: number;
    if (fatPointer === undefined) {
      const logBTree = new BTree<number, FatPointerAndCollectionList>(
        new LogBTreeConfig(),
        this.file,
        ADDRESS_LOG_BTREE,
      );
      const btreeValue = await logBTree.get(transactionID);
      if (btreeValue === undefined) throw new Error(`Transaction ID ${transactionID} is not valid`);
      pointer = btreeValue?.pointer.virtualAddress;
      length = btreeValue?.pointer.length;
    } else {
      pointer = fatPointer.virtualAddress;
      length = fatPointer.length;
    }
    const buffer = await this.file.read(pointer, length);
    return JSON.parse(buffer.toString(undefined, 0, length)) as Log;
  }
  public async visualizeLog(): Promise<void> {
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    let btreeValue = await logBTree.next();
    console.log('[');
    while (btreeValue !== undefined) {
      console.log('   [');
      const result: Log = await this.loadLog(btreeValue[0], btreeValue[1].pointer);
      for (const operation of result)
        console.log('      { function: ', operation.function, ' ; undo arguments: ', operation.undoArguments, '},');
      btreeValue = await logBTree.next(btreeValue[0], btreeValue[2]);
      console.log('   ],');
    }
    console.log(']');
  }
  /**
   * Acquire collections for a certain transaction, startTransactionLock must be acquired before calling this function
   * @param transactionID ID of the transaction that tries to
   * @param collectionNames names of the collections the transaction wants to acquire for modifying
   */
  private async acquireCollectionAccess(transactionID: number, collectionNames: Set<string>): Promise<void> {
    if (this.collectionAccess.get(transactionID) !== undefined) {
      lockRelease(this.startTransactionLock);
      throw new Error(`Transaction ${transactionID} is already active ` + RECOVERABLE_ERROR_KEYWORD);
    }
    const existingCollections = await this.getCollectionNamesPrivate();
    const sets = this.collectionAccess.values();
    for (const coll of collectionNames) {
      if (!existingCollections.has(coll)) {
        lockRelease(this.startTransactionLock);
        throw new Error(`Collection "${coll}" does not exist`);
      }
      for (const set of sets) {
        if (set.has(coll)) {
          lockRelease(this.startTransactionLock);
          throw new Error(`Collection "${coll}" is already in use by another transaction ` + RECOVERABLE_ERROR_KEYWORD);
        }
      }
    }

    if (collectionNames.size === 0) this.collectionAccess.set(transactionID, new Set<string>());
    else this.collectionAccess.set(transactionID, collectionNames);
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    const address = await this.file.alloc();
    const toInsert = {
      pointer: { virtualAddress: address, length: 0, maxLength: BLOCK_SIZE },
      collections: Array.from(collectionNames),
    };
    await logBTree.insert(transactionID, toInsert);
    const operation = {
      function: 'start',
      undoArguments: [] as Arguments,
      redoArguments: [] as Arguments,
    } as Operation;
    await this.writeToLog(transactionID, operation, toInsert);
  }
  /**
   * Add collection to transaction, only when new collection is created
   * @param transactionID ID of the transaction that creates a new collection
   * @param collectionName name of the new collection
   */
  private async addCollectionAccess(transactionID: number, collectionName: string) {
    if (this.collectionAccess.get(transactionID) === undefined) {
      lockRelease(this.methodLock);
      throw new Error("This transaction doesn't exist");
    }
    const set = this.collectionAccess.get(transactionID)!;
    set.add(collectionName);
    this.collectionAccess.set(transactionID, set);

    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    const btreeValue = await logBTree.get(transactionID);
    if (btreeValue === undefined) {
      lockRelease(this.methodLock);
      throw new Error('FILE WAS IN AN INCONSISTENT STATE !!!');
    }
    await logBTree.remove(transactionID);
    await logBTree.insert(transactionID, { pointer: btreeValue.pointer, collections: Array.from(set) });
  }
  /**
   * Edit collection of transaction, only when collection is renamed
   * @param transactionID ID of the transaction that creates a new collection
   * @param oldCollectionName old name of the collection
   * @param newCollectionName new name of the collection
   */
  private async editCollectionAccess(
    transactionID: number,
    oldCollectionName: string,
    newCollectionName: string,
  ): Promise<void> {
    if (this.collectionAccess.get(transactionID) === undefined) {
      lockRelease(this.methodLock);
      throw new Error("This transaction doesn't exist");
    }
    const set = this.collectionAccess.get(transactionID)!;
    if (!set.has(oldCollectionName)) throw new Error(`Collection ${oldCollectionName} not acquired`);
    set.add(newCollectionName);
    this.collectionAccess.set(transactionID, set);

    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    const btreeValue = await logBTree.get(transactionID);
    if (btreeValue === undefined) {
      lockRelease(this.methodLock);
      throw new Error('FILE WAS IN AN INCONSISTENT STATE !!!');
    }
    await logBTree.remove(transactionID);
    await logBTree.insert(transactionID, { pointer: btreeValue.pointer, collections: Array.from(set) });
  }
  /**
   * Check the permissions (each transaction is associated with (a number of) collection(s))
   * @param transactionID ID of the transaction that creates a new collection
   * @param operation the operation performed
   */
  private checkCollectionAccess(collectionName: string, transactionID: number | undefined): void {
    if (transactionID === TRANSACTION_ID_RESTORE) return;

    this.checkTransaction(transactionID);
    const names = this.collectionAccess.get(transactionID!);

    if (!names?.has(collectionName)) {
      lockRelease(this.methodLock);
      throw new Error(`This transaction doesn't have access to "${collectionName}"`);
    }
  }
  private checkNewCollecitonName(collectionName: string, transactionID: number | undefined): void {
    if (transactionID === TRANSACTION_ID_RESTORE) return;
    for (const key of this.collectionAccess.keys()) {
      if (key !== transactionID && this.collectionAccess.get(key)?.has(collectionName)) {
        lockRelease(this.methodLock);
        throw new Error(
          `Collection "${collectionName}" is already in use by another transaction ` + RECOVERABLE_ERROR_KEYWORD,
        );
      }
    }
  }

  private async loadCollectionAccess(): Promise<void> {
    const result = new Map<number, Set<string>>();
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);

    let btreeValue = await logBTree.next();
    while (btreeValue !== undefined) {
      const logAddress = btreeValue[1].pointer.virtualAddress;
      const buffer = await this.file.read(logAddress, btreeValue[1].pointer.length);
      const sector = buffer.toString(undefined, 0, btreeValue[1].pointer.length);
      const log = JSON.parse(sector) as Log;
      if (!(log.length > 0 && log.pop()?.function === 'commit'))
        result.set(btreeValue[0], new Set(btreeValue[1].collections));
      btreeValue = await logBTree.next(btreeValue[0], btreeValue[2]);
    }
    this.collectionAccess = result;
  }
  public async getCollectionAccess(transactionID: number): Promise<Set<string>> {
    await lockAcquire(this.methodLock);
    this.checkTransaction(transactionID);
    lockRelease(this.methodLock);
    return this.collectionAccess.get(transactionID) as Set<string>;
  }
  private async loadTransactionID(): Promise<void> {
    const buf = await this.file.read(ADDRESS_TRANSACTION_ID, 8);
    this.transactionID = buf.readInt32LE();
  }
  private async storeTransactionID(transactionID: number): Promise<void> {
    const valueBytes = Buffer.alloc(8);
    valueBytes.writeInt32LE(transactionID);
    await this.file.write(ADDRESS_TRANSACTION_ID, valueBytes);
  }
  /**
   * Use log to restore database file in consistent state
   */
  private async restore(): Promise<void> {
    await lockAcquire(this.startTransactionLock);
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    let btreeValue = await logBTree.next();
    while (btreeValue !== undefined) {
      const operations: Log = await this.loadLog(btreeValue[0], btreeValue[1].pointer);
      let operation: Operation | undefined = operations.pop();
      while (operation !== undefined) {
        if (operation.function === 'start' || operation.function === 'commit') break;
        const functionName = abbreviationToUndoFunction.get(operation.function)!;
        const functionArgs: ArgumentValue[] = [];
        const logArgs = operation.undoArguments;
        for (const arg of logArgs) {
          if (arg.type === 0) functionArgs.push(arg.value as ArgumentValue);
          if (arg.type === 1) {
            const documents: Set<Document> = new Set();
            for (const docArray of arg.value.documents) documents.add(new Map<string, Value>(docArray));
            functionArgs.push({ name: arg.value.name, documents: documents } as Collection);
          }
          if (arg.type === 2) {
            const result = new Map<string, Value>(arg.value) as Document;
            functionArgs.push(result);
          }
        }
        functionArgs.push(TRANSACTION_ID_RESTORE); // Transaction ID reserved for restoring the database
        await (this as unknown as { [index: string]: (...args: ArgumentValue[]) => Promise<void> })[functionName](
          ...functionArgs,
        );
        operation = operations.pop();
      }
      btreeValue = await logBTree.next(btreeValue[0], btreeValue[2]);
    }
    await this.clearLog();
    await this.file.commit();
    lockRelease(this.startTransactionLock);
  }
  /**
   * Execute the redo log and write it to our transactions.
   * Gets called when a follower receives a log from the leader.
   */
  async executeRedo(replicationEntries: ReplicationEntry[]) {
    for (const entry of replicationEntries) {
      const transactionID = await this.startTransaction(new Set<string>()); // get a transaction ID

      await lockAcquire(this.startTransactionLock);

      // execute it
      for (const operation of entry.command) {
        if (operation.function === 'start' || operation.function === 'commit') continue;
        const functionName = abbreviationToRedoFunction.get(operation.function)!;
        const functionArgs: ArgumentValue[] = [];
        for (const arg of operation.redoArguments) {
          if (arg.type === 0) functionArgs.push(arg.value as ArgumentValue);
          if (arg.type === 1) {
            const documents: Set<Document> = new Set();
            for (const docArray of arg.value.documents) documents.add(new Map<string, Value>(docArray));
            functionArgs.push({ name: arg.value.name, documents: documents } as Collection);
          }
          if (arg.type === 2) {
            const result = new Map<string, Value>(arg.value) as Document;
            functionArgs.push(result);
          }
        }
        functionArgs.push(TRANSACTION_ID_RESTORE);
        await (this as unknown as { [index: string]: (...args: ArgumentValue[]) => Promise<void> })[functionName](
          ...functionArgs,
        );
      }

      // write it to the log while incrementing transaction ids
      assert(transactionID !== undefined);
      for (const operation of entry.command) {
        await this.writeToLog(transactionID, operation);
      }
      // write it to the replication log
      await this.appendToReplicationLog(transactionID, entry.term);

      // release the transaction ID access
      this.collectionAccess.delete(transactionID);

      // commit
      await this.file.commit();

      lockRelease(this.startTransactionLock);
    }
  }
  /**
   * Rollback everything after the given replication index
   */
  async rollback(replicationIndex: number) {
    await lockAcquire(this.startTransactionLock);
    const logLength = this.replicationLog.getLength();
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    for (let i = 0; i < logLength - replicationIndex - 1; i++) {
      const transactionID = await this.popFromReplicationLog();
      const btreeValue = await logBTree.get(transactionID);
      await logBTree.remove(transactionID);
      assert(btreeValue !== undefined);
      const operations: Log = await this.loadLog(transactionID, btreeValue.pointer);
      let operation: Operation | undefined = operations.pop();
      while (operation !== undefined) {
        if (operation.function === 'start') break;
        if (operation.function === 'commit') continue;
        const functionName = abbreviationToUndoFunction.get(operation.function)!;
        const functionArgs: ArgumentValue[] = [];
        const logArgs = operation.undoArguments;
        for (const arg of logArgs) {
          if (arg.type === 0) functionArgs.push(arg.value as ArgumentValue);
          if (arg.type === 1) {
            const documents: Set<Document> = new Set();
            for (const docArray of arg.value.documents) documents.add(new Map<string, Value>(docArray));
            functionArgs.push({ name: arg.value.name, documents: documents } as Collection);
          }
          if (arg.type === 2) {
            const result = new Map<string, Value>(arg.value) as Document;
            functionArgs.push(result);
          }
        }
        functionArgs.push(TRANSACTION_ID_RESTORE); // Transaction ID reserved for restoring the database

        await (this as unknown as { [index: string]: (...args: ArgumentValue[]) => Promise<void> })[functionName](
          ...functionArgs,
        );
        operation = operations.pop();
      }
    }
    await this.file.commit();
    lockRelease(this.startTransactionLock);
  }

  /**
   * Collection level permission functions
   * make sure to set the valid bit to true prior to using this function
   */

  public async setCollectionPermission(
    collectionName: string,
    flagID: number | string,
    permission: keyof CollectionPermissionSchema,
    activate: boolean,
    transactionID: number | undefined,
  ) {
    if (typeof flagID === 'string') {
      flagID = await flagNameToIndex(this, flagID, transactionID);
    }
    await lockAcquire(this.methodLock);
    this.checkTransaction(transactionID);
    const collectionsBTree = new BTree<string, TripleVirtualAddressLBL>(new StringTripleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (!collectionAddresses) {
      lockRelease(this.methodLock);
      throw new Error('Collection with this name does not exist.');
    }
    if (!(flagID >= 0 && flagID < MAX_FLAGS)) {
      lockRelease(this.methodLock);
      throw new Error('Not a valid flag.');
    }
    collectionAddresses.metadata.permissionFlags[flagID][permission] = activate;
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);
    lockRelease(this.methodLock);
  }

  public async getCollectionPermissionsFlags(collectionName: string): Promise<CollectionPermissionSchema[]> {
    await lockAcquire(this.methodLock);
    const collectionsBTree = new BTree<string, TripleVirtualAddressLBL>(new StringTripleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (!collectionAddresses) {
      lockRelease(this.methodLock);
      throw new Error('Collection with this name does not exist.');
    }
    lockRelease(this.methodLock);
    return collectionAddresses.metadata.permissionFlags;
  }

  checkPermission<T extends Record<string, boolean>>(
    userAuth: userAuth | undefined,
    permission: keyof T | 'admin',
    collectionFlags?: Array<T>,
    holdingLock = true,
  ) {
    if (userAuth === undefined) {
      return;
    }
    if (permission === 'admin') {
      if (!userAuth.admin) {
        if (holdingLock) lockRelease(this.methodLock);
        throw new Error('User does not have admin permissions.' + RECOVERABLE_ERROR_KEYWORD);
      }
    } else {
      if (collectionFlags === undefined) {
        if (holdingLock) lockRelease(this.methodLock);
        throw new Error('Collection flags are needed to check collection-level permissions.');
      }
      if (!checkCollectionPermission(collectionFlags, userAuth.collectionFlags, permission)) {
        if (holdingLock) lockRelease(this.methodLock);
        throw new Error(
          'User does not have ' +
            permission.toString() +
            ' permissions in this collection.' +
            RECOVERABLE_ERROR_KEYWORD,
        );
      }
    }
    return;
  }
  /**
   * Append to replication log
   */
  private async appendToReplicationLog(transactionID: number, term: number) {
    await this.replicationLog.append(transactionID);
    await this.replicationTerms.append(term);
  }
  /**
   * Pop the last element from the replication log
   */
  private async popFromReplicationLog(): Promise<number> {
    await this.replicationTerms.pop();
    return await this.replicationLog.pop();
  }
  /**
   * Get the current term
   */
  async getCurrentTerm(): Promise<number> {
    const replicationInfo = (await this.file.read(ADDRESS_REPLICATION_INFO, 4)).readInt32LE();
    const term = (await this.file.read(replicationInfo + OFFSET_CURRENT_TERM, 4)).readInt32LE();
    return term;
  }
  /**
   * Set the term
   */
  async setTerm(term: number) {
    await lockAcquire(this.startTransactionLock);
    const termBytes = Buffer.alloc(4);
    termBytes.writeInt32LE(term);
    const replicationInfo = (await this.file.read(ADDRESS_REPLICATION_INFO, 4)).readInt32LE();
    await this.file.write(replicationInfo + OFFSET_CURRENT_TERM, termBytes);
    await this.file.commit();
    lockRelease(this.startTransactionLock);
  }

  getReplicationLogLength() {
    return this.replicationLog.getLength();
  }

  async getSuffixLog(startIndex: number): Promise<ReplicationEntry[]> {
    const logLength = this.replicationLog.getLength();
    const result: ReplicationEntry[] = [];
    const logBTree = new BTree<number, FatPointerAndCollectionList>(new LogBTreeConfig(), this.file, ADDRESS_LOG_BTREE);
    for (let i = startIndex; i < logLength; i++) {
      const transactionID = await this.replicationLog.get(i);
      const term = await this.replicationTerms.get(i);
      const btreeValue = await logBTree.get(transactionID);
      assert(btreeValue !== undefined);
      const operations: Log = await this.loadLog(transactionID, btreeValue.pointer);
      result.push({ term: term, command: operations });
    }
    return result;
  }

  async getLogTerm(index: number): Promise<number> {
    return await this.replicationTerms.get(index);
  }
}

/**
 * Cursor class to traverse a certain traversable Field in a given Collection
 * Cursor objects can be obtained through the `createCursor()` method in class Database
 */
export class Cursor {
  private collectionName: string;
  private btree: BTree<FieldBTreeKey, void> | null;
  private current?: FieldBTreeKey;
  private end: FieldBTreeKey | undefined;
  private firstTimeRetrieving: boolean;
  private isDone: boolean;
  private hint: number | undefined;
  private traversingOrder: boolean; // true == next() ; false == prev()
  private database: Database;
  private inclusive: boolean;
  /**
   * Creates a Cursor object
   *
   * @param collectionName the name of the Collection that is traversed
   * @param btree the BTree object to traverse, if null => empty cursor that is directly done
   * @param database the DB object for which the traversing has to be done
   * @param traversingOrder order in which to traverse ('true' is increasing of startingValue, 'false' is decreasing of startingValue)
   * @param startingValue value where traversing has to start
   * @param endValue value where traversing has to end
   */
  constructor(
    collectionName: string,
    btree: BTree<FieldBTreeKey, void> | null,
    database: Database,
    hint: number | undefined,
    traversingOrder: boolean,
    startingValue?: FieldBTreeKey,
    endValue?: FieldBTreeKey,
    inclusive: boolean = true,
  ) {
    this.collectionName = collectionName;
    this.current = startingValue;
    this.firstTimeRetrieving = true;
    this.traversingOrder = traversingOrder;
    this.database = database;
    this.hint = hint;
    this.end = endValue;
    this.inclusive = inclusive;
    if (btree) {
      this.btree = btree;
      this.isDone = false;
    } else {
      this.btree = null;
      this.isDone = true;
    }
  }
  /**
   * Retrieve the document the Cursor points to, it points to nothing when not advanced yet and it advances itself once when this is the case
   * @param transactionID the ID of the transaction calling this method
   * @returns undefined if the Cursor is done traversing, otherwise returns the Document containing the value of the current node to where the Cursor points
   */
  public async retrieveDocument(transactionID: number | undefined): Promise<Document | undefined> {
    this.database.checkTransaction(transactionID);
    await lockAcquire(this.database.methodLock);
    // make function "getDataAtAddress"
    if (this.isDone) {
      lockRelease(this.database.methodLock);
      return undefined;
    }
    if (this.firstTimeRetrieving) await this.advanceCursorPrivate();
    if (this.isDone) {
      lockRelease(this.database.methodLock);
      return undefined;
    }
    const documentID = this.current!.id;
    this.firstTimeRetrieving = false;
    const res = await this.database.getDocumentPrivate(documentID, this.collectionName);
    /* c8 ignore next unreachable */
    if (res === undefined) {
      lockRelease(this.database.methodLock);
      throw new Error('Retrieved document undefined, but `next()` call did not return undefined');
    }
    lockRelease(this.database.methodLock);
    return res;
  }
  /**
   * Advance the Cursor
   * @param transactionID the ID of the transaction calling this method
   * @returns true if has a next value, returns false if traversing has ended
   */
  public async advanceCursor(transactionID: number | undefined): Promise<[boolean, number | undefined]> {
    this.database.checkTransaction(transactionID);
    await lockAcquire(this.database.methodLock);
    if (!this.btree) {
      this.isDone = true;
      return [false, this.hint];
    }
    let next = undefined;
    if (this.firstTimeRetrieving) {
      if (this.traversingOrder) {
        next = await this.btree.next(this.current, this.hint, this.inclusive);
      } else {
        next = await this.btree.prev(this.current, this.hint, this.inclusive);
      }
    } else {
      if (this.traversingOrder) {
        next = await this.btree.next(this.current, this.hint);
      } else {
        next = await this.btree.prev(this.current, this.hint);
      }
    }
    this.firstTimeRetrieving = false;
    if (next === undefined) {
      this.isDone = true;
      lockRelease(this.database.methodLock);
      return [false, this.hint];
    } else if (this.end !== undefined) {
      this.current = next[0];
      this.hint = next[2];
      if (this.inclusive) {
        if (this.traversingOrder && this.compareKeys(this.end, this.current) < 0) {
          this.isDone = true;
          lockRelease(this.database.methodLock);
          return [false, this.hint];
        } else if (!this.traversingOrder && this.compareKeys(this.end, this.current) > 0) {
          this.isDone = true;
          lockRelease(this.database.methodLock);
          return [false, this.hint];
        } else {
          lockRelease(this.database.methodLock);
          return [true, this.hint];
        }
      } else {
        if (this.traversingOrder && this.compareKeys(this.end, this.current) <= 0) {
          this.isDone = true;
          lockRelease(this.database.methodLock);
          return [false, this.hint];
        } else if (!this.traversingOrder && this.compareKeys(this.end, this.current) >= 0) {
          this.isDone = true;
          lockRelease(this.database.methodLock);
          return [false, this.hint];
        } else {
          lockRelease(this.database.methodLock);
          return [true, this.hint];
        }
      }
    } else {
      this.current = next[0];
      this.hint = next[2];
      lockRelease(this.database.methodLock);
      return [true, this.hint];
    }
  }

  private async advanceCursorPrivate(): Promise<[boolean, number | undefined]> {
    if (!this.btree) {
      this.isDone = true;
      return [false, this.hint];
    }
    let next = undefined;
    if (this.firstTimeRetrieving) {
      if (this.traversingOrder) {
        next = await this.btree.next(this.current, this.hint, this.inclusive);
      } else {
        next = await this.btree.prev(this.current, this.hint, this.inclusive);
      }
    } else {
      if (this.traversingOrder) {
        next = await this.btree.next(this.current, this.hint);
      } else {
        next = await this.btree.prev(this.current, this.hint);
      }
    }
    this.firstTimeRetrieving = false;
    if (next === undefined) {
      this.isDone = true;
      return [false, this.hint];
    } else if (this.end !== undefined) {
      this.current = next[0];
      this.hint = next[2];
      if (this.inclusive) {
        if (this.traversingOrder && this.compareKeys(this.end, this.current) < 0) {
          this.isDone = true;
          return [false, this.hint];
        } else if (!this.traversingOrder && this.compareKeys(this.end, this.current) > 0) {
          this.isDone = true;
          return [false, this.hint];
        } else {
          return [true, this.hint];
        }
      } else {
        if (this.traversingOrder && this.compareKeys(this.end, this.current) <= 0) {
          this.isDone = true;
          return [false, this.hint];
        } else if (!this.traversingOrder && this.compareKeys(this.end, this.current) >= 0) {
          this.isDone = true;
          return [false, this.hint];
        } else {
          return [true, this.hint];
        }
      }
    } else {
      this.current = next[0];
      this.hint = next[2];
      return [true, this.hint];
    }
  }
  /**
   * Check if Cursor is done traversing the whole Collection
   * @param transactionID the ID of the transaction calling this method
   * @returns true if the Cursor is done traversing, false if not
   */
  public isDoneTraversing(transactionID: number | undefined): boolean {
    this.database.checkTransaction(transactionID);
    return this.isDone;
  }

  private compareKeys(key1: FieldBTreeKey, key2: FieldBTreeKey): number {
    /* c8 ignore next 4 */
    const compareValues = (v1: Value, v2: Value): number => {
      if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
      else if (typeof v1 === 'number') return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : v1 - v2;
      else return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
    };

    const valueComparison = compareValues(key1.value, key2.value);
    return valueComparison !== 0 ? valueComparison : compareValues(key1.id, key2.id);
  }
}

export function checkCollectionPermission<T extends Record<string, boolean>>(
  collectionFlags: Array<T>,
  userAuthFlags: boolean[],
  permission: keyof T,
): boolean {
  for (let i = 0; i < MAX_FLAGS; i++) {
    if (userAuthFlags[i] && collectionFlags[i][permission] && collectionFlags[i]['valid']) {
      return true;
    }
  }
  return false;
}
