// @author: Ward Van Nuffelen, Ilias Deschuyter
// @date: 2024-11-18

//import type { BTree } from './btree.mjs';
// import { mock } from 'node:test';
import { InMemoryBlockFileMock, type BlockFile, type ByteString, type VirtualAddress } from './freeblockfile.mjs';
import { type File } from './file.mjs';
// import { BTree, type BTreeConfig } from './btree.mjs';
// import { MockFile } from './file.mjs';
// import { get } from 'node:http';

//From assignment, we have to be able to:
// - Create or open database file <- Functions from file
// - Insert documents into collection <- Update zero block, add collection zero block and create b-trees for all traversable fields
// - Update and delete documents <- Update b-trees correctly
// - Traverse collections:
// >> Creating a cursor to traverse in order of a given traversable field <- Class constructor, every instance specific to one collection and one traversable field in that collection
// >> Retrieving document cursor points at <- Return id value to inspect
// >> Moving the cursor to the next document <- Iterate over keys of b-tree leaf nodes
//Inspect documents <- Find all field values associated with document id?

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
// type DataBase = Set<Collection>;
export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_KEY = 20;
export const MAXIMUM_LENGTH_FIELD_VALUE = 100;

export class Database {
  /**
   * Creates an instance of the DataBase class
   *
   * @param file an empty file where (see below) all collections and their BTrees will be stored
   */
  private _file: BlockFile;
  private collectionsBTreeAddress: VirtualAddress;
  private mockCollections: Set<Collection> = new Set<Collection>(); // Delete this in non mock final version
  // private mockCollections: Set<Collection>;
  private constructor /** File layout:
   * - zero block
   * - list of collections
   * - collections + btrees
   *
   * ZERO BLOCK:
   * >> length of list of collections
   *
   * LIST OF COLLECTIONS:
   * >> pointers to collection zero blocks + collection name
   * >>>> collection zero block: length of list of documents + length of list of btrees
   * >>>> list of documents: pointer to document + document id
   * >>>> list of btrees: pointer to btree zero block + key name
   *
   * COLLECTIONS + BTREES:
   * >> collection zero block: length of list of documents + length of list of btrees
   * >> list of documents: pointer to document + document id
   * >> list of btrees: pointer to btree zero block + key name
   */(file: BlockFile, collectionsBTreeAddress: VirtualAddress) {
    this._file = file;

    this.collectionsBTreeAddress = collectionsBTreeAddress;
  }

  /**
   * Opens a file stored database, the file is expected to be formatted accordingly, i.e. created with Database.create()
   *
   * @param file A File instance in which the database is stored
   * @returns The Database object
   */
  public static async open(file: File): Promise<Database> {
    let blockFile = await InMemoryBlockFileMock.open(file);
    let collectionsBTreeAddress = (await blockFile.read(0, 8)).readDoubleLE(0);
    return Promise.resolve(new Database(blockFile, collectionsBTreeAddress));
  }

  /**
   * This functions creates an empty database in the empty file.
   *
   * @param file Empty file in which to create the Database
   */
  public static async create(file: File): Promise<Database> {
    let blockFile = await InMemoryBlockFileMock.open(file);
  }

  // basic functions (to be made async)
  // basic functions
  public async createEmptyCollection(collectionName: string): Promise<void> {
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
    let uniqueId = true;
    let docId;
    for (const field of document) {
      if (field.name === 'id') {
        hasIdField = true;
        docId = field.value;
        break;
      }
    }
    if (!hasIdField) throw new Error('no ID field in document');

    let uniqueName = true;
    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        for (const d of c.documents) {
          for (const field of d) {
            if (field.name === 'id' && field.value === docId) {
              uniqueId = false;
              break;
            }
          }
        }
        c.documents.add(document);
        uniqueName = false;
        break;
      }
    }
    if (uniqueName) {
      const d = new Set<Document>();
      d.add(document);
      const c = { name: collectionName, documents: d };
      this.mockCollections.add(c);
    }
    if (!uniqueId) throw new Error('Document doenst have unique id');
    return Promise.resolve();
  }
  /**
   * Deletes a document
   *
   * @param documentId collection has to contain document with this id value
   * @param collectionName collection with this name has to exist
   */
  public async deleteDocument(documentId: string | number, collectionName: string): Promise<void> {
    let existingName = false;
    let existingDoc = false;

    for (const { name: n, documents: d } of this.mockCollections) {
      if (n === collectionName) {
        existingName = true;
        for (const doc of d) {
          for (const { name: fieldName, value: val } of doc) {
            if (fieldName === 'id' && val === documentId) {
              d.delete(doc);
              existingDoc = true;
              break;
            }
          }
        }
        //d.delete()
        break;
      }
    }
    if (!existingName) throw new Error("Collection with given name doesn't exist");
    if (!existingDoc) throw new Error("Document with given id doesn't exist");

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
  createCursor(
    collectionName: string,
    fieldName: string,
    _startValue: number | string | undefined,
    _traversingOrder: boolean,
  ): Cursor {
    const field: Field = { name: 'id', value: 1 };
    return new Cursor(collectionName, fieldName, field);
  }
  /**
   * Commit the changes made
   */
  commit(): void {}

  // other functions (to be made async)
  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(collectionName: string): Promise<void> {
    let uniqueName = true;

    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        this.mockCollections.delete(c);
        uniqueName = false;
        break;
      }
    }
    if (uniqueName) throw new Error("Collection with given name doesn't exist");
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
    let existingName = false;
    let goodNewName = true;

    for (const c of this.mockCollections) {
      if (c.name === oldCollectionName) {
        for (const coll of this.mockCollections) {
          if (coll.name !== oldCollectionName && coll.name === newCollectionName) goodNewName = false;
          break;
        }
        if (goodNewName) c.name = newCollectionName;
        existingName = true;
        break;
      }
    }
    if (!goodNewName) throw new Error("New name isn't unique");
    if (!existingName) throw new Error("Collection with given name doesn't exist");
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
  public async addField(collectionName: string, documentId: string | number, field: Field): Promise<void> {
    let existingName = false;
    let existingDoc = false;
    let existingField = false;

    if (field.name === 'id') throw new Error('.');
    for (const { name: n, documents: d } of this.mockCollections) {
      if (n === collectionName) {
        existingName = true;
        for (const doc of d) {
          for (const { name: fieldName, value: val } of doc) {
            if (fieldName === 'id' && val === documentId) {
              existingDoc = true;
              for (const { name: fName } of doc) {
                if (fName === field.name) {
                  existingField = true;
                  break;
                }
              }
              if (!existingField) {
                doc.add(field);
              } else throw new Error('field doesnt exisd');
              break;
            }
          }
        }
        //d.delete()
        break;
      }
    }

    if (!existingName) throw new Error("Collection with given name doesn't exist");
    if (!existingDoc) throw new Error("Document with given id doesn't exist");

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
  deleteField(_collectionName: string, _documentId: string | number, _fieldName: string): void {}
  /**
   * Change value of a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this name has to exist
   * @param newValue new value of the given field
   */
  // low prio
  changeFieldValue(
    _collectionName: string,
    _documentId: string | number,
    _fieldName: string,
    _newValue: boolean | string | number,
  ): void {}
  /**
   * Rename all fields with given field name of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param oldFieldName field with this name has to exist
   * @param newFieldName new name of the given field
   */
  // low prio
  renameFields(_collectionName: string, _oldFieldName: string, _newFieldName: string): void {}
  /**
   * Get a representation of the whole DataBase
   *
   * @returns a set of collections
   */
  public async getDatabase(): Promise<Set<Collection>> {
    return Promise.resolve(this.mockCollections); // /!\ REPRESENTATION EXPOSURE /!\
  }
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(): Promise<Set<string>> {
    const result = new Set<string>();
    // get the collections BTree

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
        return Promise.resolve(c); // /!\ REPRESENTATION EXPOSURE /!\
      }
    }
    throw new Error('');
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentId document with this id has to exist
   * @param collectionName collection with this name has to exist
   * @returns a document
   */
  public async getDocument(documentId: string | number, collectionName: string): Promise<Document> {
    const collection = await this.getCollection(collectionName);
    for (const d of collection.documents) {
      for (const field of d) {
        if (field.name === 'id' && field.value === documentId) return Promise.resolve(d); // /!\ REPRESENTATION EXPOSURE /!\
      }
    }
    throw new Error('Document not found');
  }
  /**
   * Get a value of a given field of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this name has to exist
   * @returns a field
   */
  public async getField(collectionName: string, documentId: string | number, fieldName: string): Promise<Field> {
    const doc = await this.getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) return Promise.resolve(field); // /!\ REPRESENTATION EXPOSURE /!\
    }
    throw new Error('fieldname doesnt exist');
  }
}

class Cursor {
  /**
   * Creates an instance of the Cursor class
   *
   * @param collectionName an array of nodes of the BTree that have yet to be explored
   * @param fieldName the zero block of the BTree which is to be traversed
   */
  //private btree;
  // private _fieldName: string;
  // private _collectionName: string;
  constructor(_fieldName: string, _collectionName: string, _field: Field) {}
  /**
   * @returns the Document of the current node to where the Cursor points
   */
  public async retrieveDocument(): Promise<Document> {
    return Promise.resolve(new Set<Field>() as Document);
  }
  /**
   * Advance the Cursor
   */
  public async advanceCursor(): Promise<void> {}
  /**
   * Indicates whether or not the all fields have been traversed or not
   *
   * @returns true iff all fields have been traversed or not
   */
  public async hasNext(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
