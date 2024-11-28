// @author: Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date: 2024-11-25

import { PageTableFile, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';
import { type File } from './file.mjs';
import { BTree } from './btree.mjs';
import { CollectionBTreeConfig, FieldBTreeConfig, IndexBTreeConfig, DocumentBTreeConfig } from './btreeconfigs.mjs';
import { bytesToPointer } from './utils.mjs';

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
export interface FieldBTreeKey {
  value: Value;
  id: Value;
}
/**
 * Interface for collections of a database
 */
export interface Collection {
  name: string;
  documents: Set<Document>;
}

/**
 * Interface for key of Field BTrees
 */
export interface FieldBTreeKey {
  value: Value;
  id: Value;
}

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
    const blockFile = await PageTableFile.open(file);
    return new Database(blockFile);
  }

  // basic functions (to be made async)
  // basic functions
  public async createEmptyCollection(collectionName: string): Promise<void> {
    // to get rid of build error, remove later
    if (this.file === undefined) throw new Error('File is undefined, should not be possible');
    /** TO DO:
     * check if no collections exist, if not:
     * >> create new collection
     * >> create new collection btree
     * >> store collection btree pointer in zero block
     * if at least one collection already exists:
     * >> check if given collection name is unique (error? if not)
     * add collection to collection btree
     * create new collection zero block
     */
    if (collectionName === '') throw new Error('Collection name cannot be empty string');
    const c = { name: collectionName, documents: new Set<Document>() };
    this.mockCollections.add(c);
    return Promise.resolve();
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

    const collection = await this.getCollection(collectionName);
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
    const collection = await this.getCollection(collectionName);
    const document = await this.getDocument(documentId, collectionName);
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
    collectionName: string,
    fieldName: string,
    startValue?: FieldBTreeKey,
    traversingOrder?: boolean,
  ): Promise<Cursor> {
    if (fieldName.startsWith('_')) throw new Error(`Cursor objects van only be made of traversable Fields`);

    // Find zero block of the Collection with given name
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, 0);
    const collectionZeroBlockAddress = (await collectionsBTree.get(collectionName))!;
    if (collectionZeroBlockAddress === undefined)
      throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    // Check if Field is traversable, if so: already do the BTree logic to check whether or not Field exists in the given Collection
    const indexBTreeRoot = bytesToPointer(
      collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2),
    );
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = indexBTree.get(fieldName);
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, indexBTreeRoot);

    if (startValue === undefined) return Promise.resolve(new Cursor(collectionName, fieldBTree, this, true));
    if (traversingOrder === undefined)
      return Promise.resolve(new Cursor(collectionName, fieldBTree, this, true, startValue));
    return Promise.resolve(new Cursor(collectionName, fieldBTree, this, traversingOrder, startValue));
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
    const names = await this.getCollectionNames();
    if (!names.has(collectionName)) throw new Error("Collection with given name deosn't exist in the DataBase");
    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        this.mockCollections.delete(c);
        break;
      }
    }
    return Promise.resolve();
  }
  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  // low prio
  public async renameCollection(oldCollectionName: string, newCollectionName: string): Promise<void> {
    /** TO DO:
     * check if new collection isnt already taken (error? if not unique)
     * find collection name in collection btree (error? if doesnt exist)
     * rename collection
     */
    const names = await this.getCollectionNames();
    if (names.has(newCollectionName)) throw new Error('Collection with given new name already exists in the DataBase');
    const collection = await this.getCollection(oldCollectionName);
    collection.name = newCollectionName;
    return Promise.resolve();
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
    const document = await this.getDocument(documentId, collectionName);
    for (const f of document) {
      if (f.name === field.name) throw new Error('Field with name already exists in the given document');
    }
    document.add(field);
    return Promise.resolve();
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
    if (fieldName === 'id') throw new Error('Field "id" cannot be removed');
    const document = await this.getDocument(documentId, collectionName);
    const field = await this._getField(collectionName, documentId, fieldName);
    document.delete(field);
    return Promise.resolve();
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
    const field = await this._getField(collectionName, documentId, fieldName);
    field.value = newValue;
    return Promise.resolve();
  }
  /**
   * Rename all fields with given field name of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param oldFieldName field with this name has to exist
   * @param newFieldName new name of the given field
   */
  // low prio
  public async renameFields(collectionName: string, oldFieldName: string, newFieldName: string): Promise<void> {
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
    if (oldFieldName === 'id') throw new Error('Field "id" cannot be renamed');
    const collection = await this.getCollection(collectionName);
    for (const doc of collection.documents) {
      for (const { name: fieldName } of doc) {
        if (fieldName === newFieldName) throw new Error('Field with new name already exists within the collection');
      }
    }
    for (const doc of collection.documents) {
      for (const field of doc) {
        if (field.name === oldFieldName) {
          field.name = newFieldName;
          break;
        }
      }
    }
    return Promise.resolve();
  }

  /**
   * Get a representation of the whole DataBase
   *
   * @returns a set of collections
   */
  public async getDatabase(): Promise<Set<Collection>> {
    const result = new Set<Collection>();
    for (const collectionName of await this.getCollectionNames()) {
      result.add(await this.getCollection(collectionName));
    }
    return result;
  }

  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(): Promise<Set<string>> {
    const result = new Set<string>();
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, 0);
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      result.add(collectionKeyValue[0]);
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0]);
    }

    return result;
  }

  /**
   *
   * @param documentAddress Address of the document, has to be block aligned with current implementation
   */
  private async addressToDocument(documentAddress: VirtualAddress): Promise<Document> {
    const result: Document = new Set<Field>();
    const sector = (await this.file.read(documentAddress)).toString();
    const doc = JSON.parse(sector) as Record<string, Value>;
    for (const key of Object.keys(doc)) {
      const field = { name: key, value: doc[key] } as Field;
      result.add(field);
    }
    return result;
  }

  private async getDocumentBTree(collectionName: string): Promise<BTree<Value, VirtualAddress>> {
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, 0);
    const collectionZeroBlock = await collectionsBTree.get(collectionName);
    if (collectionZeroBlock === undefined) {
      throw new Error('Collection with given name not found');
    }

    // get the address of BTree of Documents
    const locationBytes = await this.file.read(collectionZeroBlock, 8); //Virtual Address Length /!\
    const documentsBTreeAddress = bytesToPointer(locationBytes);
    const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, documentsBTreeAddress);
    return documentBTree;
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
    const collection: Collection = { name: collectionName, documents: new Set<Document>() };
    const documentBTree = await this.getDocumentBTree(collectionName);
    let documentKeyValue = await documentBTree.next();
    while (documentKeyValue !== undefined) {
      collection.documents.add(await this.addressToDocument(documentKeyValue[1]));
      documentKeyValue = await documentBTree.next(documentKeyValue[0]);
    }

    return collection;
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentId document with this id has to exist
   * @param collectionName collection with this name has to exist
   * @returns a document
   */
  public async getDocument(documentId: Value, collectionName: string): Promise<Document> {
    const documentBTree = await this.getDocumentBTree(collectionName);
    const documentKeyValue = await documentBTree.get(documentId);
    if (documentKeyValue === undefined) {
      throw new Error('Document with given Id not found in given Collection');
    }
    const document = await this.addressToDocument(documentKeyValue);
    return document;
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
     * >>>> I think this is fine, the amount of memory accesses is the same anyways.
     */
    const doc = await this.getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        const result: Field = { name: field.name, value: field.value };
        return result;
      }
    }
    throw new Error("Field with given name doesn't exist");
  }

  private async _getField(collectionName: string, documentId: Value, fieldName: string): Promise<Field> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    const doc = await this.getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        return Promise.resolve(field); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error("Field with given name doesn't exist");
  }

  /**
   * Creates a deepclone of a Collection object
   */
  private deepCloneCollection(collection: Collection): Collection {
    const cloneCollection: Collection = { name: collection.name, documents: new Set<Document>() };
    for (const document of collection.documents) {
      cloneCollection.documents.add(this.deepCloneDocument(document));
    }
    return cloneCollection;
  }

  /**
   * Creates a deepclone of a Document object
   */
  private deepCloneDocument(document: Document): Document {
    const cloneDocument: Document = new Set<Field>();
    for (const field of document) {
      cloneDocument.add(this.cloneField(field));
    }
    return cloneDocument;
  }

  /**
   * Creates a clone of a Field object
   */
  private cloneField(field: Field): Field {
    return { name: field.name, value: field.value };
  }
}

class Cursor {
  private collectionName: string;
  private btree: BTree<FieldBTreeKey, VirtualAddress>;
  private current?: FieldBTreeKey;
  private firstTimeRetrieving: boolean;
  private isDone: boolean;
  private hint: number | undefined;
  private traversingOrder: boolean; // true == next() ; false == prev()
  private database: Database; //make private once linter stops complaining
  /**
   * Creates an instance of the Cursor class
   *
   * @param btree the BTree object to traverse
   * @param startingValue value where traversing has to start
   * @param traversingOrder order in which to traverse ('true' is upwards of startingValue, 'false' is downwards of startingValue)
   * @param database the DB object for which the traversing has to be done
   */
  constructor(
    collectionName: string,
    btree: BTree<FieldBTreeKey, VirtualAddress>,
    database: Database,
    traversingOrder: boolean,
    startingValue?: FieldBTreeKey,
  ) {
    this.collectionName = collectionName;
    this.btree = btree;
    this.current = startingValue;
    this.firstTimeRetrieving = true;
    this.isDone = false;
    this.traversingOrder = traversingOrder;
    this.database = database;
    this.hint = undefined;
  }
  /**
   * @returns undefined if the Cursor is done traversing, otherwise returns the Document containing the value of the current node to where the Cursor points
   */
  public async retrieveDocument(): Promise<Document | undefined> {
    // make function "getDataAtAddress"
    if (this.isDone) return undefined;
    if (this.firstTimeRetrieving) await this.advanceCursor();
    if (this.isDone) return undefined;
    if ((await this.btree.get(this.current!)) === undefined) throw new Error('Value undefined');
    const documentId = this.current!.id;
    return await this.database.getDocument(documentId, this.collectionName);
  }
  /**
   * Advance the Cursor
   * @returns true if has a next value, returns false if traversing has ended
   */
  public async advanceCursor(): Promise<boolean> {
    let next = undefined;
    if (this.traversingOrder) {
      next = await this.btree.next(this.current, this.hint);
    } else {
      next = await this.btree.prev(this.current, this.hint);
    }
    if (next === undefined) {
      this.isDone = true;
      return false;
    } else {
      this.current = next[0];
      this.hint = next[2];
      return true;
    }
  }
  /**
   * Inidicates whether or not the Cursor is done traversing or not
   */
  public isDoneTraversing(): boolean {
    return this.isDone;
  }
}
