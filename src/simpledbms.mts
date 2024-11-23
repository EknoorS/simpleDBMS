// @author: Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date: 2024-11-23

// import { mock } from 'node:test';
import { InMemoryBlockFileMock, type BlockFile, type ByteString } from './freeblockfile.mjs';
import { type File } from './file.mjs';

import { BTree, MockBTree } from './btree.mjs';
import { CollectionBTreeConfig, DocumentBTreeConfig, FieldBTreeConfig, IndexBTreeConfig } from './btreeconfigs.mjs';
import { MockFile } from './file.mjs';
import { bytesToPointer, pointerToBytes } from './utils.mjs';
import { promiseHooks } from 'node:v8';

//From assignment, we have to be able to:
// - Create or open database file <- Functions from file
// - Insert documents into collection <- Update zero block, add collection zero block and create b-trees for all traversable fields
// - Update and delete documents <- Update b-trees correctly
// - Traverse collections:
// >> Creating a cursor to traverse in order of a given traversable field <- Class constructor, every instance specific to one collection and one traversable field in that collection
// >> Retrieving document cursor points at <- Return id value to inspect
// >> Moving the cursor to the next document <- Iterate over keys of b-tree leaf nodes
//Inspect documents <- Find all field values associated with document id?

/**
 * Type for values of Field objects
 */
export type Value = string | boolean | number;
/**
 * Interface for fields of documents in a collection of a database
 * Non-traversable fields have a name starting with "_"
 */
export interface Field {
  name: string;
  value: Value;
}
/**
 * Type for documents of a collection in a database
 */
export type Document = Set<Field>;
/**
 * Interface for collections of a database
 */
export interface Collection {
  name: string;
  documents: Set<Document>;
}
// following values aren't definite, should be discussed
export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_KEY = 20;
export const MAXIMUM_LENGTH_FIELD_VALUE = 100;
export const LENGTH_LIST_LENGTH_VALUE = 20;
const VIRTUAL_ADDRESS_LENGTH = 8;

export class Database {
  /**
   * Creates an instance of the DataBase class
   *
   * @param file an empty file where (see below) all collections and their BTrees will be stored
   */
  private file: BlockFile;
  private mockCollections: Set<Collection> = new Set<Collection>(); // Delete this in non mock final version
  // private mockCollections: Set<Collection>;
  /** File layout:
   * 1) zero block
   * 2) btree of collections
   * 3) collection zero block
   * 4) btree of documents (sorted on document id with value pointer to addressOfDocument)
   * 5) index btree
   * 6) btree(s) of single traversable field
   * 7) documents
   *
   * Zero block:
   * >> pointer to BTree of Collections
   *
   * BTree of Collections:
   * >> sorted on Collection name
   * >> with value: pointer Collection zero block
   *
   * Collection zero block:
   * >> stores pointer to BTree of Documents
   * >> stores pointer to BTree of all traversable Fields ("id" excluded)
   *
   * BTree of Documents:
   * >> sorted on Document "id"
   * >> with value: pointer to address in file where Document is stored
   *
   * Index BTree:
   * >> = BTree of all traversable Fields ("id" exlcuded)
   * >> sorted on Field name
   * >> with value: pointer to BTree of that traversable Field
   *
   * COLLECTIONS + BTREES:
   * >> collection zero block: length of list of documents + length of list of btrees
   * >> list of documents: pointer to document + document id
   * >> list of btrees: pointer to btree zero block + key name
   *
   * BTree(s) of single traversable Field:
   * >> sorted on Field value concatenated with Document "id" value
   * >> with value: ???
   *
   * Documents
   * >> worden geaccessed met behulp van BTree of Documents
   * >> bevatten ALLE Fields (ook non-traversable)
   *
   *
   *
   * /!\ ? Q: Do we create BTreeConfig classes for all possible combinations of key- and value-types so that all methods can use these? ? /!\
   */

  //private file: BlockFile,
  private constructor(file: BlockFile) {
    this.file = file;
  }

  /**
   * Opens a file stored database, the file is expected to be formatted accordingly, i.e. created with Database.create()
   *
   * @param file A File instance in which the database is stored
   * @returns The Database object
   */
  public static async open(file: File): Promise<Database> {
    const blockFile = await InMemoryBlockFileMock.open(file);
    return new Database(blockFile);
  }

  /**
   * This functions initializes an empty database in the empty file.
   *
   * @param file Empty file in which to create the Database
   */
  public static async create(file: File): Promise<Database> {
    const blockFile = await InMemoryBlockFileMock.open(file);
    // create the BTree of collections
    const collectionsBTree = new MockBTree(new CollectionBTreeConfig(), file);

    // write the address of the BTree at address 0 of the file
    const collectionsBTreeAddress = pointerToBytes(collectionsBTree.getRoot()!);
    await blockFile.write(0, collectionsBTreeAddress);

    return new Database(blockFile);
  }

  // basic functions (to be made async)
  // basic functions
  /**
   * Helper function to create empty collections in the database
   *
   * @param collectionName Name of the to be created empty collection
   */
  private async createEmptyCollection(collectionName: string): Promise<void> {
    // Validate collection name
    if (!collectionName || collectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME) {
      throw new Error(
        `Invalid collection name. Must be non-empty and less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters.`,
      );
    }
    // Read root pointer of the collections BTree from the zero block
    const zeroBlock = await this.file.read(0, VIRTUAL_ADDRESS_LENGTH);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    // Load BTree of collections
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress); // ERROR because File still has to change to BlockFile in BTree.mts
    // Check if collection with same name already exists
    if (collectionsBTree.get(collectionName) !== undefined) {
      throw new Error('Collection with this name already exists.');
    }
    // Create a new zero block for the collection
    const collectionZeroBlockAddress = await this.file.alloc();
    collectionsBTree.insert(collectionName, collectionZeroBlockAddress);

    // /!\ The following has been inspired by the create function, very much not certain about this:

    // Create documents b-tree for this collection
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file); // ERROR because File still has to change to BlockFile in BTree.mts
    // Create index b-tree for this collection
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file); // ERROR because File still has to change to BlockFile in BTree.mts

    // Layout in collectionZeroBlockAddress is:
    // documentBTreeRoot (VIRTUAL_ADDRESS_LENGTH bytes), indexBTreeRoot(VIRTUAL_ADDRESS_LENGTH bytes),
    // documentListAddress (VIRTUAL_ADDRESS_LENGTH bytes), fieldListAddress (VIRTUAL_ADDRESS_LENGTH bytes),
    // documentListLength (LENGTH_LIST_LENGTH_VALUE bytes), fieldListLength (LENGTH_LIST_LENGTH_VALUE bytes)

    const documentBTreeRoot = pointerToBytes(documentsBTree.getRoot()!);
    await this.file.write(collectionZeroBlockAddress, documentBTreeRoot);

    const indexBTreeRoot = pointerToBytes(indexBTree.getRoot()!);
    await this.file.write(collectionZeroBlockAddress, indexBTreeRoot);

    const documentListAddress = await this.file.alloc();
    const documentListAddressByteString = pointerToBytes(documentListAddress);
    await this.file.write(collectionZeroBlockAddress, documentListAddressByteString);

    const fieldListAddress = await this.file.alloc();
    const fieldListAddressByteString = pointerToBytes(fieldListAddress);
    await this.file.write(collectionZeroBlockAddress, fieldListAddressByteString);

    return;
  }
  /**
   * Creates a document
   *
   * @param document has field "id" which is unique within the collection
   * @param collectionName if a collection with this name exists, it is added to that collection. If not, a new collection is made.
   */
  public async createDocument(document: Document, collectionName: string): Promise<void> {
    /** TO DO:
     * check if given document has "id" field (error? if doesn't exist)
     * find collection using collection btree (error? if doesn't exist)
     * follow to collection zero block
     * check if "id" btree exists, if not:
     * >> create "id" btree
     * >> create btrees for all (other) traversable fields
     * >> add pointers to these btrees in index btree of the collection
     * if it does exist:
     * >> check if "id" unique using "id" btree and add to that btree
     * >> check for each traversable field if a btree already exist, if not:
     * >>>> create btree for that traversable field
     * >>>> add pointers to these btrees in index btree of the collection
     * >> if it does:
     * >>>> add value to btree
     * store document somewhere in file
     */
    let hasIdField = false;
    let docId;
    for (const field of document) {
      if (field.name === 'id') {
        hasIdField = true;
        docId = field.value;
        break;
      }
    }
    if (!hasIdField) throw new Error('no ID field in document');

    const collection = await this._getCollection(collectionName);
    for (const document of collection.documents) {
      for (const field of document) {
        if (field.name === 'id' && field.value === docId) throw new Error("Document doesn't have unique id");
      }
    }
    collection.documents.add(document);
    return Promise.resolve();
  }
  /**
   * Deletes a document
   *
   * @param documentId collection has to contain document with this id value
   * @param collectionName collection with this name has to exist
   */
  public async deleteDocument(documentId: Value, collectionName: string): Promise<void> {
    /** TO DO:
     * check if collection with given name exists (error? if doesn't exist)
     * find collection zero block
     * find document with given id using "id" btree (error? if doesn't exist)
     * delete document from "id" field
     * find document in file
     * delete values from all traversable field btrees associated with given document
     * ? if traversable field btree becomes empty after this deletion, delete btree ?
     */
    const collection = await this._getCollection(collectionName);
    const document = await this._getDocument(documentId, collectionName);
    collection.documents.delete(document);
    return Promise.resolve();
  }
  /**
   * Creates a Cursor object to traverse a certain field of a certain collection
   *
   * @param collectionName collection with this name has to exist
   * @param fieldName collection has to contain key with this name
   * @param startValue value from which to start traversing
   * @param traversingOrder direction of where to traverse in (true == upwards ; false == downwards)
   * @returns a Cursor object
   */
  public async createCursor(
    _collectionName: string,
    _fieldName: string,
    startValue: Value,
    traversingOrder: boolean,
  ): Promise<Cursor> {
    /** TO DO:
     * find btree of given traversable field (error? if doesnt exist)
     * give btree + starting value + order of traversal + database object to Cursor constructor
     */
    const btreeExample = new BTree(new FieldBTreeConfig(), new MockFile());
    return Promise.resolve(new Cursor(btreeExample, startValue.toString(), traversingOrder, this));
  }
  /**
   * Commit the changes made
   */
  public async commit(): Promise<void> {
    /** TO DO:
     * ???
     */
    return Promise.resolve();
  }

  // other functions
  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(collectionName: string): Promise<void> {
    /** TO DO:
     * find collection zero block in collection btree (error? if doesnt exist)
     * delete all btrees associated with documents of this collection (free those blocks)
     * delete all documents of this collection (free those blocks)
     * free collection zero block
     * delete entry in collection collection btree
     */
    // Read root pointer of the collections BTree from the zero block
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    // Load BTree of collections
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress); // ERROR because File still has to change to BlockFile in BTree.mts
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    // Check if collection with name exists
    if (collectionZeroBlockAddress === undefined) {
      throw new Error("Collection with this name doesn't exist.");
    }
    // Get collection zero block data
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress);
    const documentBTreeRoot = collectionZeroBlockData.readUIntLE(0, VIRTUAL_ADDRESS_LENGTH);
    const indexBTreeRoot = collectionZeroBlockData.readUIntLE(VIRTUAL_ADDRESS_LENGTH, 2 * VIRTUAL_ADDRESS_LENGTH);
    const documentListAddress = collectionZeroBlockData.readUIntLE(
      2 * VIRTUAL_ADDRESS_LENGTH,
      3 * VIRTUAL_ADDRESS_LENGTH,
    );
    const fieldListAddress = collectionZeroBlockData.readUIntLE(3 * VIRTUAL_ADDRESS_LENGTH, 4 * VIRTUAL_ADDRESS_LENGTH);
    const documentListLength = collectionZeroBlockData.readUIntLE(
      4 * VIRTUAL_ADDRESS_LENGTH,
      4 * VIRTUAL_ADDRESS_LENGTH + LENGTH_LIST_LENGTH_VALUE,
    );
    const fieldListLength = collectionZeroBlockData.readUIntLE(
      4 * VIRTUAL_ADDRESS_LENGTH + LENGTH_LIST_LENGTH_VALUE,
      4 * VIRTUAL_ADDRESS_LENGTH + 2 * LENGTH_LIST_LENGTH_VALUE,
    );
    // Free all space taken up by the collection

    // /!\ TO BE IMPLEMENTED: DELETE documentBTree EN indexBTree

    await this.file.free(documentListAddress, documentListLength);
    await this.file.free(fieldListAddress, fieldListLength);
    await this.file.free(collectionZeroBlockAddress);
    collectionsBTree.remove(collectionName);
    return;
  }
  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  // low prio
  public async renameCollection(oldCollectionName: string, newCollectionName: string): Promise<void> {
    // Validate collection name
    if (!newCollectionName || newCollectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME) {
      throw new Error(
        `Invalid new collection name. Must be non-empty and less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters.`,
      );
    }
    // Read root pointer of the collections BTree from the zero block
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    // Load BTree of collections
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress); // ERROR because File still has to change to BlockFile in BTree.mts
    // Check if collection with same name already exists, if not change collection name
    if (collectionsBTree.get(newCollectionName) !== undefined) {
      throw new Error('Collection with this new name already exists.');
    }
    const collectionZeroBlockAddress = collectionsBTree.get(oldCollectionName);
    collectionsBTree.remove(oldCollectionName);
    collectionsBTree.insert(newCollectionName, collectionZeroBlockAddress!);
    return;
  }
  /**
   * Add a field to a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param field field to add to the document with given id of the given collection
   */
  // low prio
  public async addField(collectionName: string, documentId: Value, field: Field): Promise<void> {
    /** TO DO:
     * find collection zero block in collection btree (error? if doesnt exist)
     * find document "id" in "id" btree (error? if doesnt exist)
     * find document in file
     * check if document doesnt already have this field (error? if it does)
     * add field to document
     * check if field traversable, if not:
     * >> /
     * if it is traversable:
     * >> check in collection index btree if btree of this field already exists, if so:
     * >>>> add value of this document there
     * >> if not:
     * >>>> create new btree
     * >>>> add btree pointer to index btree
     * >>>> add value to new btree
     */
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);
    const documentBTreeRoot = collectionZeroBlockData.subarray(undefined, VIRTUAL_ADDRESS_LENGTH);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = documentsBTree.get(documentId);
    if (!documentAddressInFile)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    // TO DO: add field to document in file
    if (field.name.startsWith('_')) return;
    // TO DO: cast this type to NodePointer
    const indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    let fieldBTreeRoot = indexBTree.get(field.name);
    if (!fieldBTreeRoot) {
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      fieldBTree.insert(field.name, field.value);
    } else {
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file);
      fieldBTreeRoot = fieldBTree.getRoot();
      if (!fieldBTreeRoot) throw new Error(`I don't understand why this value is undefined`);
      fieldBTree.insert(field.name, field.value);
      indexBTree.insert(field.name, fieldBTreeRoot);
    }
    return;
  }
  /**
   * Delete a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this key name has to exist
   */
  // low prio
  public async deleteField(collectionName: string, documentId: Value, fieldName: string): Promise<void> {
    /** TO DO:
     * find collection zero block in collection btree (error? if doesnt exist)
     * find document "id" in "id" btree (error? if doesnt exist)
     * find document in file
     * check if document has this field (error? if it doesnt)
     * delete field from document
     * check if field was traversable, if not:
     * >> /
     * if it was traversable:
     * >> find in collection index btree the btree of this field
     * >> delete value from the given document
     * >> ? if this was last value, do we delete this btree and also delete reference in index btree ?
     */

    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);
    const documentBTreeRoot = collectionZeroBlockData.subarray(undefined, VIRTUAL_ADDRESS_LENGTH);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = documentsBTree.get(documentId);
    if (!documentAddressInFile)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    // TO DO: delete field from document in file & get value of the field (to use in fieldBTree later)
    const fieldValue: Value = 0;

    if (fieldName.startsWith('_')) return;
    // TO DO: cast this type to NodePointer
    const indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = indexBTree.get(fieldName);
    if (!fieldBTreeRoot) throw new Error(`Field with name "${fieldName}" doesn't exist`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    // TO DO: do all the remaining code in this if-block correctly
    const idToBytes: ByteString = documentId as ByteString;
    const valueToBytes = fieldValue as ByteString;
    const fieldBTreeEntry: ByteString;
    fieldBTreeEntry.write(idToBytes);
    fieldBTreeEntry.write(valueToBytes);
    fieldBTree.remove(fieldBTreeEntry);

    return;
  }
  /**
   * Change value of a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this name has to exist
   * @param newValue new value of the given field
   */
  // low prio
  public async changeFieldValue(
    collectionName: string,
    documentId: Value,
    fieldName: string,
    newValue: boolean | string | number,
  ): Promise<void> {
    /** TO DO:
     * find collection zero block in collection btree (error? if doesnt exist)
     * find document "id" in "id" btree (error? if doesnt exist)
     * find document in file
     * check if document has this field (error? if it doesnt)
     * if field of which value needs to be changed == "id":
     * >> check uniqueness of new value in document "id" btree (error? if not unique)
     * change field value
     * check if field traversable, if not:
     * >> /
     * if it is traversable:
     * >> find in collection index btree the reference to btree of this field
     * >> change value for field there
     */
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);
    const documentBTreeRoot = collectionZeroBlockData.subarray(undefined, VIRTUAL_ADDRESS_LENGTH);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = documentsBTree.get(documentId);
    if (!documentAddressInFile)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    // TO DO: change field in document in file & get original value of the field (to use in fieldBTree later)
    const fieldValue: Value = 0;

    if (fieldName.startsWith('_')) return;
    // TO DO: cast this type to NodePointer
    const indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = indexBTree.get(fieldName);
    if (!fieldBTreeRoot) throw new Error(`Field with name "${fieldName}" doesn't exist`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    // TO DO: do all the remaining code in this if-block correctly
    const idToBytes: ByteString = documentId as ByteString;
    const valueToBytes = fieldValue as ByteString;
    const fieldBTreeEntry: ByteString;
    fieldBTreeEntry.write(valueToBytes);
    fieldBTreeEntry.write(idToBytes);
    fieldBTree.remove(fieldBTreeEntry);

    fieldBTreeEntry.write(newValue);
    fieldBTree.insert(fieldBTreeEntry, documentAddressInFile);

    return;
  }
  /**
   * Rename all fields with given field name of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param oldFieldName field with this name has to exist
   * @param newFieldName new name of the given field
   */
  // low prio
  public async renameTraversableFields(
    collectionName: string,
    oldFieldName: string,
    newFieldName: string,
  ): Promise<void> {
    /** TO DO:
     * find collection zero block in collection btree (error? if doesnt exist)
     * find field in index btree, if doesnt exist there (error? if field doesnt exist):
     * >> ???
     * if it does:
     * >> find btree of field which is to be renamed
     * >> go to all documents and rename this field
     * >> change field name in index btree
     *
     * /!\ Q: what do we do when a non traversable field has to be renamed?
     * >> go over all document to check whether or not they have this field ==> inefficient
     * >> for now, change this function to `renameTraversableField`
     */
    if (oldFieldName.startsWith('_')) return;
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);
    // TO DO: cast this type to NodePointer
    const indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = indexBTree.get(oldFieldName);
    if (!fieldBTreeRoot) throw new Error(`Field with name "${oldFieldName}" doesn't exist`);
    indexBTree.remove(oldFieldName);
    indexBTree.insert(newFieldName, fieldBTreeRoot);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    let dataFromBtree = fieldBTree.next()!;
    while (dataFromBtree) {
      const addressOfDocument = dataFromBtree[1];
      const currentKey = dataFromBtree[0];
      // TO DO: add code that changes name of field in document with given address
      const tmp = fieldBTree.next(currentKey);
      if (!tmp) break;
      dataFromBtree = tmp;
    }

    return;
  }
  /**
   * Get a representation of the whole DataBase
   *
   * @returns a set of collections
   */
  public async getDatabase(): Promise<Set<Collection>> {
    /** TO DO:
     * use implementation of `getCollection` for every collection in the collection btree
     */
    return Promise.resolve(new Set(this.mockCollections));
  }
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(): Promise<Set<string>> {
    /** TO DO:
     * traverse collection btree
     * put all names in a set
     */
    const result = new Set<string>();
    for (const { name: n } of this.mockCollections) {
      result.add(n);
    }
    return Promise.resolve(result);
  }
  /**
   * Get a representation of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @returns a collection
   */
  public async getCollection(collectionName: string): Promise<Collection> {
    /** TO DO:
     * check if collection exists using collection btree (error? if doesnt exist)
     * use implementation of `getDocument` for every document in the collection (use document "id" btree)
     */
    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        const result: Collection = { name: c.name, documents: new Set(c.documents) };
        return Promise.resolve(result);
      }
    }
    throw new Error('Collection with given name not found');
  }
  private async _getCollection(collectionName: string): Promise<Collection> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        return Promise.resolve(c); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error('Collection with given name not found');
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentId document with this id has to exist
   * @param collectionName collection with this name has to exist
   * @returns a document
   */
  public async getDocument(documentId: Value, collectionName: string): Promise<Document> {
    /** TO DO:
     * check if collection exists using collection btree (error? if doesnt)
     * go to collection zero block
     * check if document exists using document "id" btree (error? if doesnt)
     * go to document in file
     * return document (with right representation)
     */
    const collection = await this.getCollection(collectionName);
    for (const d of collection.documents) {
      for (const field of d) {
        if (field.name === 'id' && field.value === documentId) return Promise.resolve(new Set(d));
      }
    }
    throw new Error('Document with given Id not found in given Collection');
  }

  private async _getDocument(documentId: Value, collectionName: string): Promise<Document> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    const collection = await this._getCollection(collectionName);
    for (const d of collection.documents) {
      for (const field of d) {
        if (field.name === 'id' && field.value === documentId) return Promise.resolve(d); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error('Document with given Id not found in given Collection');
  }
  /**
   * Get a value of a given field of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this name has to exist
   * @returns a Field
   */
  public async getField(collectionName: string, documentId: Value, fieldName: string): Promise<Field> {
    /** TO DO:
     * use implementation of `getDocument` to get to document
     * instead of returning document, return right field
     *
     * /!\ Q: Do we differentiate between traversable and non-traversable Fields?
     * >> I.e. is it maybe more efficient to implement this differently for traversable Fields becaue we have access to the BTree where the value is stored?
     */
    const doc = await this.getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        const result: Field = { name: field.name, value: field.value };
        return Promise.resolve(result);
      }
    }
    throw new Error("Field with given name doesn't exist");
  }
  private async _getField(collectionName: string, documentId: Value, fieldName: string): Promise<Field> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    const doc = await this._getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        return Promise.resolve(field); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error("Field with given name doesn't exist");
  }
}

class Cursor {
  private btree: BTree<string, Value>;
  private current: string;
  private firstTimeRetrieving: boolean;
  private isDone: boolean;
  private traversingOrder: boolean; // true == next() ; false == prev()
  _database: Database; //make private once linter stops complaining
  /**
   * Creates an instance of the Cursor class
   *
   * @param btree the BTree object to traverse
   * @param startingValue value where traversing has to start
   * @param traversingOrder order in which to traverse ('true' is upwards of startingValue, 'false' is downwards of startingValue)
   * @param database the DB object for which the traversing has to be done
   */
  constructor(btree: BTree<string, Value>, startingValue: string, traversingOrder: boolean, database: Database) {
    this.btree = btree;
    this.current = startingValue;
    this.firstTimeRetrieving = true;
    this.isDone = false;
    this.traversingOrder = traversingOrder;
    this._database = database;
  }
  /**
   * @returns undefined is the Cursor is done traversing, otherwise returns the Document containing the value of the current node to where the Cursor points
   */
  public async retrieveDocument(): Promise<Document | undefined> {
    /** TO DO:
     * implement using methods from `Database` class
     */
    if (this.firstTimeRetrieving) await this.advanceCursor();
    if (this.isDone) return Promise.resolve(undefined);
    //const valueRetrievedFromBTree = this.btree.get(this.current);
    // gebruik "this.current" (en eventueel "valueRetrievedFromBTree", alhoewel ik denk dat je deze eigenlijk niet nodig hebt)
    // om het juiste document op te zoeken mbv de daarvoor bestaande btrees
    throw new Error('Not yet implemented');
  }
  /**
   * Advance the Cursor
   * @returns true if has a next value, returns false if traversing has ended
   */
  public async advanceCursor(): Promise<boolean> {
    let next;
    if (this.traversingOrder) next = this.btree.next(this.current.toString());
    else next = this.btree.prev(this.current.toString());
    if (next === undefined) {
      this.isDone = true;
      return Promise.resolve(false);
    } else {
      this.current = next[0];
      return Promise.resolve(true);
    }
  }
  /**
   * Inidicates whether or not the Cursor is done traversing or not
   */
  public async isDoneTraversing(): Promise<boolean> {
    return Promise.resolve(this.isDone);
  }
}
