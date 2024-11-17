// @author: Ward Van Nuffelen, Ilias Deschuyter
// @date: 2024-11-17

//import type { BTree } from './btree.mjs';
import { type BlockFile } from './freeblockfile.mjs';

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
 * Interface for fields of documents in a collection of a database
 * Non-traversable fields have a name starting with "_"
 */
export interface Field {
  name: string;
  value: string | boolean | number;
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
  constructor(
    private file: BlockFile,
    /** File layout:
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
     */
  ) {}
  // basic functions (to be made async)
  /**
   * Creates a document
   *
   * @param document has field "id" which is unique within the collection
   * @param collectionName if a collection with this name exists, it is added to that collection. If not, a new collection is made.
   */
  async createDocument(_document: Document, _collectionName: string): Promise<void> {
    await this.file.alloc(1);
  }
  /**
   * Deletes a document
   *
   * @param documentId collection has to contain document with this id value
   * @param collectionName collection with this name has to exist
   */
  deleteDocument(_documentId: string | number, _collectionName: string): void {}
  /**
   * Creates a Cursor object to traverse a certain field of a certain collection
   *
   * @param collectionName collection with this name has to exist
   * @param fieldName collection has to contain key with this name
   * @param startValue value from which to start traversing
   * @param traversingOrder direction of where to traverse in (true == upwards ; false == downwards)
   * @returns
   */
  createCursor(
    _collectionName: string,
    _fieldName: string,
    _startValue: number | string | undefined,
    _traversingOrder: boolean,
  ): Cursor {
    return new Cursor('', '');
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
  deleteCollection(_collectionName: string): void {}
  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  // low prio
  renameCollection(_oldCollectionName: string, _newCollectionName: string): void {}
  /**
   * Add a field to a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param field field to add to the document with given id of the given collection
   */
  // low prio
  addField(_collectionName: string, _documentId: string | number, _field: Field): void {}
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
  getDatabase(): Set<Collection> {
    return new Set<Collection>();
  }
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  getCollectionNames(): Set<string> {
    return new Set<string>();
  }
  /**
   * Get a representation of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @returns a collection
   */
  getCollection(_collectionName: string): Collection {
    const c: Collection = { documents: new Set<Document>(), name: '' };
    return c;
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentId document with this id has to exist
   * @param collectionName collection with this name has to exist
   * @returns a document
   */
  getDocument(_documentId: string | number, _collectionName: string): Document {
    return new Set<Field>() as Document;
  }
  /**
   * Get a value of a given field of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this name has to exist
   * @returns a field
   */
  getField(_collectionName: string, _documentId: string | number, _fieldName: string): Field {
    const f: Field = { name: '', value: '' };
    return f;
  }
}

class Cursor {
  /**
   * Creates an instance of the Cursor class
   *
   * @param collectionName an array of nodes of the BTree that have yet to be explored
   * @param fieldName the zero block of the BTree which is to be traversed
   */
  constructor(
    //private btree: BTree<string,?> ,
    _fieldName: string,
    _collectionName: string,
  ) {}
  /**
   * @returns the Document of the current node to where the Cursor points
   */
  retrieveDocument(): Document {
    return new Set<Field>() as Document;
  }
  /**
   * Advance the Cursor
   */
  advanceCursor(): void {}
  /**
   * Indicates whether or not the all fields have been traversed or not
   *
   * @returns true iff all fields have been traversed or not
   */
  hasNext(): boolean {
    return false;
  }
}
