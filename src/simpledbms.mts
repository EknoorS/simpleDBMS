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
  private constructor(
    private file: InMemoryBlockFileMock,
    private current_cursor: Cursor|undefined //Should this later be expanded to a list of cursors (i.e. can multiple queries be performed at the same time)?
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
  createDocument(document_id: string|number, collection_name: string, key_value_pairs: Map<[key: string, traversable: boolean], number|string|boolean>):void {} 
  deleteDocument(document_id: string|number, collection_name: string):void {} 
  createCursor(collection_name: string, key: string, start_value: number|string, higher_than_start_value: boolean):Cursor {return Cursor.create("","")}
  commit():void {}
  // other functions (to be made async)
  deleteCollection(collection_name: string):void {}
  changeCollectionName(old_collection_name: string, new_collection_name: string):void {} 
  addField(collection_name: string, document_id: string|number, key: string, value: boolean|string|number, traversable: boolean):void {}
  deleteField(collection_name: string, document_id: string|number, key: string):void {}
  changeFieldValue(collection_name: string, document_id: string|number, key: string, new_value: boolean|string|number, traversable: boolean):void {}
  changeFieldName(collection_name: string, document_id: string|number, old_key: string, new_key: string):void {} 
  getDataBase():Set<Set<Map<string, string|number|boolean>>> {return new Set<Set<Map<string, string|number|boolean>>>()}
  getCollection(collection_name: string):Set<Map<string, string|number|boolean>> {return new Set<Map<string, string|number|boolean>>()}
  getDocument(document_id: string|number, collection_name: string):Map<string, string|number|boolean> {return new Map<string, string|number|boolean>()}
  getFieldValue(collection_name: string, document_id: string|number, key: string):string|number|boolean {return 0} 
}

class Cursor {
  private constructor(
    private blocksToDo: Array<number>,
    private btreeZeroBlock: number, 
  ){
    //blocksToDo.push(btreeZeroBlock.rootNode)
  }
  static create(collection_name:string, key:string):Cursor{return new Cursor([],0)}
  next():string|number {return 0}
  hasNext():boolean {return this.blocksToDo.length>0}
}