// @author: Ward Van Nuffelen, Ilias Deschuyter
// @date: 2024-11-18

import { BTree, type BTreeConfig } from './btree.mjs';
import { MockFile } from './file.mjs';
import type { ByteString } from './freeblockfile.mjs';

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
export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_KEY = 20;
export const MAXIMUM_LENGTH_FIELD_VALUE = 100;

export class Database {
  /**
   * Creates an instance of the DataBase class
   *
   * @param file an empty file where (see below) all collections and their BTrees will be stored
   */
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
   * BTree(s) of single traversable Field:
   * >> sorted on Field value concatenated with Document "id" value
   * >> with value: ???
   *
   * Documents
   * >> worden geaccessed met behulp van BTree of Documents
   * >> bevatten ALLE Fields (ook non-traversable)
   */

  //private file: BlockFile,
  private mockCollections: Set<Collection>;
  constructor() {
    this.mockCollections = new Set<Collection>();
  }
  // basic functions
  public async createEmptyCollection(collectionName: string): Promise<void> {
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
    const btreeExample = new BTree(
      new (class implements BTreeConfig<string, string> {
        compareKeys(key1: string, key2: string): number {
          return key1.localeCompare(key2);
        }

        keyToBytes(key: string): ByteString {
          return Buffer.from(key) as ByteString;
        }

        valueToBytes(value: string): ByteString {
          return Buffer.from(value) as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [string, number] {
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      new MockFile(),
    );
    return Promise.resolve(new Cursor(btreeExample, startValue.toString(), traversingOrder, this));
  }
  /**
   * Commit the changes made
   */
  public async commit(): Promise<void> {
    return Promise.resolve();
  }

  // other functions
  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(collectionName: string): Promise<void> {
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
    const names = await this.getCollectionNames();
    if (names.has(newCollectionName)) throw new Error('Collection with given new name already exists in the DataBase');
    const collection = await this._getCollection(oldCollectionName);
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
    const document = await this._getDocument(documentId, collectionName);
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
    if (fieldName === 'id') throw new Error('Field "id" cannot be removed');
    const document = await this._getDocument(documentId, collectionName);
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
    if (oldFieldName === 'id') throw new Error('Field "id" cannot be renamed');
    const collection = await this._getCollection(collectionName);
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
    return Promise.resolve(new Set(this.mockCollections));
  }
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(): Promise<Set<string>> {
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
    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        const result: Collection = { name: c.name, documents: new Set(c.documents) };
        return Promise.resolve(result);
      }
    }
    throw new Error('Collection with given name not found');
  }
  private async _getCollection(collectionName: string): Promise<Collection> {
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
    const collection = await this.getCollection(collectionName);
    for (const d of collection.documents) {
      for (const field of d) {
        if (field.name === 'id' && field.value === documentId) return Promise.resolve(new Set(d));
      }
    }
    throw new Error('Document with given Id not found in given Collection');
  }

  private async _getDocument(documentId: Value, collectionName: string): Promise<Document> {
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
    const doc = await this._getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        return Promise.resolve(field); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error("Field with given name doesn't exist");
  }
}

//https://stackoverflow.com/questions/32494174/can-you-create-nested-classes-in-typescript
class Cursor {
  /**
   * Creates an instance of the Cursor class
   *
   * @param btree the BTree object to traverse
   * @param startingValue value where traversing has to start
   * @param traversingOrder order in which to traverse ('true' is upwards of startingValue, 'false' is downwards of startingValue)
   * @param database the DB object for which the traversing has to be done
   */
  private btree: BTree<string, Value>;
  private current: string;
  private firstTimeRetrieving: boolean;
  private isDone: boolean;
  private traversingOrder: boolean; // true == next() ; false == prev()
  _database: Database; //make private once linter stops complaining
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
}
