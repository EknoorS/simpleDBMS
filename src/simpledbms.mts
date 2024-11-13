// author: Ward Van Nuffelen, Ilias Deschuyter
// date: 2024-11-13

import type { InMemoryBlockFileMock } from './freeblockfile.mjs';

//From assignment, we have to be able to:
// - Create or open database file <- Functions from file
// - Insert documents into collection <- Update zero block, add collection zero block and create b-trees for all traversable fields
// - Update and delete documents <- Update b-trees correctly
// - Traverse collections:
  // >> Creating a cursor to traverse in order of a given traversable field <- Class constructor, every instance specific to one collection and one traversable field in that collection
  // >> Retrieving document cursor points at <- Return id value to inspect
  // >> Moving the cursor to the next document <- Iterate over keys of b-tree leaf nodes
//Inspect documents <- Find all field values associated with document id?

export class Database {
  /**
   * Creates an instance of the DataBase class
   * 
   * @param file an empty file where (see below) all collections and their BTrees will be stored
   */
  private constructor(
    private file: InMemoryBlockFileMock,
    /** File layout:
     * - zero block 
     * - list of collections
     * - collections + btrees
     * 
     * with ...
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
   * @param document_id unique within the collection
   * @param collection_name if a collection with this name exists, it is added to that collection. If not, a new collection is made.
   * @param key_value_pairs the document fields with their values (id excluded)
   */
  createDocument(document_id: string|number, collection_name: string, key_value_pairs: Map<[key: string, traversable: boolean], number|string|boolean>):void {} 
  /**
   * Deletes a document
   * 
   * @param document_id collection has to contain document with this id
   * @param collection_name collection with this name has to exist
   */
  deleteDocument(document_id: string|number, collection_name: string):void {} 
  /**
   * Creates a Cursor object to traverse a certain field of a certain collection
   * 
   * @param collection_name collection with this name has to exist
   * @param key collection has to contain key with this name
   * @param start_value value from which to start traversing
   * @param higher_than_start_value direction of where to traverse
   * @returns 
   */
  createCursor(collection_name: string, key: string, start_value: number|string, higher_than_start_value: boolean):Cursor {return Cursor.create("","")}
  /**
   * Commit the changes made
   */
  commit():void {}

  // other functions (to be made async)
  /**
   * Delete a collection
   * 
   * @param collection_name collection with this name has to exist
   */
  deleteCollection(collection_name: string):void {}
  /**
   * Change collection name
   * 
   * @param old_collection_name the collection of which the name has to be changed
   * @param new_collection_name the new name of the collection
   */
  changeCollectionName(old_collection_name: string, new_collection_name: string):void {} 
  /**
   * Add a field to a given document in a given collection
   * 
   * @param collection_name collection with this name has to exist
   * @param document_id document with this id has to exist
   * @param key key with this name has to not exist in the document
   * @param value value of the new field
   * @param traversable indicate whether the new field is traversable or not
   */
  addField(collection_name: string, document_id: string|number, key: string, value: boolean|string|number, traversable: boolean):void {}
  /**
   * Delete a given field of a given document of a given collection
   * 
   * @param collection_name collection with this name has to exist
   * @param document_id document with this id has to exist
   * @param key field with this key name has to exist
   */
  deleteField(collection_name: string, document_id: string|number, key: string):void {}
  /**
   * Change value of a given field of a given document of a given collection
   * 
   * @param collection_name collection with this name has to exist
   * @param document_id document with this id has to exist
   * @param key field with this name has to exist
   * @param new_value new value of the given field
   * @param traversable indicate whether new value of the field is traversable or not
   */
  changeFieldValue(collection_name: string, document_id: string|number, key: string, new_value: boolean|string|number, traversable: boolean):void {}
  /**
   * Change name of a given field of a given document of a given collection
   * 
   * @param collection_name collection with this name has to exist
   * @param document_id document with this id has to exist
   * @param old_key field with this name has to exist
   * @param new_key new name of the given field
   */
  changeFieldName(collection_name: string, document_id: string|number, old_key: string, new_key: string):void {} 
  /**
   * Get a representation of the whole DataBase
   * 
   * @returns a Map (DataBase) from string (collection name) to Sets (collections) of Maps (documents) from string (field) to string|number|boolean (value)
   */
  getDataBase():Map<string, Set<Map<string, string|number|boolean>>> {return new Map<string, Set<Map<string, string|number|boolean>>>()}
  /**
   * Get a representation of a given collection
   * 
   * @param collection_name collection with this name has to exist
   * @returns a Set (collection) of Maps (documents) from string (field) to string|number|boolean (value)
   */
  getCollection(collection_name: string):Set<Map<string, string|number|boolean>> {return new Set<Map<string, string|number|boolean>>()}
  /**
   * Get a representation of a given document in a given collection
   * 
   * @param document_id document with this id has to exist
   * @param collection_name collection with this name has to exist 
   * @returns a Map (documents) from string (field) to string|number|boolean (value)
   */
  getDocument(document_id: string|number, collection_name: string):Map<string, string|number|boolean> {return new Map<string, string|number|boolean>()}
  /**
   * Get a value of a given field of a given document in a given collection
   * 
   * @param collection_name collection with this name has to exist
   * @param document_id document with this id has to exist 
   * @param key field with this name has to exist 
   * @returns a string|number|boolean (value)
   */
  getFieldValue(collection_name: string, document_id: string|number, key: string):string|number|boolean {return 0} 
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
   * @param collection_name collection with this name has to exist in the DataBase from where this object is created
   * @param key field with this name has to exist in the collection 
   * @returns a new Cursor object
   */
  static create(collection_name:string, key:string):Cursor{return new Cursor([],0)}
  /**
   * Advance the Cursor
   * 
   * @returns the value of the current node, and advances the Cursors
   */
  advance():string|number {return 0}
  /**
   * Indicates whether or not the all fields have been traversed or not
   * 
   * @returns true iff all fields have been traversed or not
   */
  hasNext():boolean {return this.blocksToDo.length>0}
}