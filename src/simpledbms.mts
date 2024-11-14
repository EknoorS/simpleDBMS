// author: Ward Van Nuffelen, Ilias Deschuyter
// date: 2024-11-13

import { InMemoryBlockFileMock } from './freeblockfile.mjs';

//From assignment, we have to be able to:
// - Create or open database file <- Functions from file
// - Insert documents into collection <- Update zero block, add collection zero block and create b-trees for all traversable fields
// - Update and delete documents <- Update b-trees correctly
// - Traverse collections:
  // >> Creating a cursor to traverse in order of a given traversable field <- Class constructor, every instance specific to one collection and one traversable field in that collection
  // >> Retrieving document cursor points at <- Return id value to inspect
  // >> Moving the cursor to the next document <- Iterate over keys of b-tree leaf nodes
//Inspect documents <- Find all field values associated with document id?

export interface Field {
  key: string,
  value: string|boolean|number
}
export type Document = Set<Field>;
export interface Collection {
  name: string,
  documents: Set<Document>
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
  constructor(
    private file: InMemoryBlockFileMock = new InMemoryBlockFileMock(),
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
  ) {

  }
  // basic functions (to be made async)
  /**
   * Creates a document
   * 
   * @param document has field "id" which is unique within the collection
   * @param collectionName if a collection with this name exists, it is added to that collection. If not, a new collection is made.
   * @param keyTraversablePairs has to contain all fields from the document (except for "id")
   */
  createDocument(document: Document, collectionName: string, keyTraversablePairs: Map<string, boolean>):void {} 
  /**
   * Deletes a document
   * 
   * @param documentId collection has to contain document with this id
   * @param collectionName collection with this name has to exist
   */
  deleteDocument(documentId: string|number, collectionName: string):void {} 
  /**
   * Creates a Cursor object to traverse a certain field of a certain collection
   * 
   * @param collectionName collection with this name has to exist
   * @param key collection has to contain key with this name
   * @param startValue value from which to start traversing
   * @param traversingOrder direction of where to traverse in (true == upwards ; false == downwards)
   * @returns 
   */
  createCursor(collectionName: string, key: string, startValue: number|string, traversingOrder: boolean):Cursor {return Cursor.create("","")}
  /**
   * Commit the changes made
   */
  commit():void {}

  // other functions (to be made async)
  /**
   * Delete a collection
   * 
   * @param collectionName collection with this name has to exist
   */
  deleteCollection(collectionName: string):void {}
  /**
   * Change collection name
   * 
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  changeCollectionName(oldCollectionName: string, newCollectionName: string):void {} 
  /**
   * Add a field to a given document in a given collection
   * 
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param field field to add to the document with given id of the given collection
   * @param traversable indicate whether the new field is traversable or not
   */
  addField(collectionName: string, documentId: string|number, field: Field, traversable: boolean):void {}
  /**
   * Delete a given field of a given document of a given collection
   * 
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param key field with this key name has to exist
   */
  deleteField(collectionName: string, documentId: string|number, key: string):void {}
  /**
   * Change value of a given field of a given document of a given collection
   * 
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param key field with this name has to exist
   * @param newValue new value of the given field
   * @param traversable indicate whether new value of the field is traversable or not
   */
  changeFieldValue(collectionName: string, documentId: string|number, key: string, newValue: boolean|string|number, traversable: boolean):void {}
  /**
   * Change name of a given field of a given document of a given collection
   * 
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param oldKey field with this name has to exist
   * @param newKey new name of the given field
   */
  changeSingleFieldName(collectionName: string, documentId: string|number, oldKey: string, newKey: string):void {} 
    /**
   * Change name of a all fields with given field name of a given document in a given collection
   * 
   * @param collectionName collection with this name has to exist
   * @param oldKey field with this name has to exist
   * @param newKey new name of the given field
   */
  changeAllFieldNames(collectionName: string, oldKey: string, newKey: string):void {} 
  /**
   * Get a representation of the whole DataBase
   * 
   * @returns a Map (DataBase) from string (collection name) to Sets (collections) of Maps (documents) from string (field) to string|number|boolean (value)
   */
  getDatabase():Set<Collection> {return new Set<Collection>()}
  /**
   * Get a representation of a given collection
   * 
   * @param collectionName collection with this name has to exist
   * @returns a Set (collection) of Maps (documents) from string (field) to string|number|boolean (value)
   */
  getCollection(collectionName: string):Collection {const c:Collection = {documents: new Set<Document>, name: ""}; return c;}
  /**
   * Get a representation of a given document in a given collection
   * 
   * @param documentId document with this id has to exist
   * @param collectionName collection with this name has to exist 
   * @returns a Map (documents) from string (field) to string|number|boolean (value)
   */
  getDocument(documentId: string|number, collectionName: string):Document {return new Set<Field> as Document}
  /**
   * Get a value of a given field of a given document in a given collection
   * 
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist 
   * @param key field with this name has to exist 
   * @returns a string|number|boolean (value)
   */
  getField(collectionName: string, documentId: string|number, key: string):Field {const f: Field = {key: "", value: ""}; return f;} 
}

class Cursor {
  /**
   * Creates an instance of the Cursor class
   * 
   * @param blocksToDo an array of nodes of the BTree that have yet to be explored
   * @param btreeZeroBlock the zero block of the BTree which is to be traversed
   */
  private constructor(
    private blocksToDo: Array<number>,
    private btreeZeroBlock: number, 
  ){
    //blocksToDo.push(btreeZeroBlock.rootNode)
  }
  /**
   * Creates a Cursor object 
   * 
   * @param collectionName collection with this name has to exist in the DataBase from where this object is created
   * @param key field with this name has to exist in the collection 
   * @returns a new Cursor object
   */
  static create(collectionName:string, key:string):Cursor{return new Cursor([],0)}
  /**
   * Advance the Cursor
   * 
   * @returns the value of the current node, and advances the Cursor to the next node
   */
  advance():string|number {return 0}
  /**
   * Indicates whether or not the all fields have been traversed or not
   * 
   * @returns true iff all fields have been traversed or not
   */
  hasNext():boolean {return this.blocksToDo.length>0}
}