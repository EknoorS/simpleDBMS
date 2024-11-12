// author: Ward Van Nuffelen, Ilias Deschuyter
// date: 2024-11-11

import type { InMemoryBlockFileMock } from './freeblockfile.mjs';

//From assignment, we have to be able to:
//Create or open database file <- Functions from file
//Insert documents into collection <- Update zero block, add collection zero block and create b-trees for all traversable fields
//Update and delete documents <- Update b-trees correctly
//Traverse collections
  //  Creating a cursor to traverse in order of a given traversable field <- Class constructor, every instance specific to one collection and one traversable field in that collection
  //  Retrieving document cursor points at <- Return id value to inspect
  //  Moving the cursor to the next document <- Iterate over keys of b-tree leaf nodes
//Inspect documents <- Find all field values associated with document id?

//Note: I think only one cursor should be active at a time, not a whole bunch
export class Database {
  private constructor(
    private file: InMemoryBlockFileMock
    /** File layout:
     * Per file:
     * -> Zero block: Map of key:collection-name and value:collection-zero-block-pointer
     * Per collection:
     * -> Collection zero block: Map of key:field-name and value:btree-root-node-pointer
     * -> All b-tree node blocks with traversable field value keys and document id values in leaf nodes
     */
  ) {

  }
  // basic functions (to be made async)
  createDocument(document_id: string, collection_name: string, key_traversable_value_pairs: Map<string, number|string|boolean>):void {} 
  deleteDocument(document_id: string, collection_name: string):void {} 
  createCursor(collection_name: string, key: string, start_value: number|string, higher_than_start_value: boolean):Cursor {return new Cursor([], 0)}
  commit():void {}
  // other functions (to be made async)
  deleteCollection(name: string):void {}
  changeCollectionName(old_collection_name: string, new_collection_name: string):void {} 
  changeDocumentId(collection_name: string, old_document_id: string, new_document_id: string):void {}
  addField(collection_name: string, document_id: string, key: string, value: boolean|string|number, traversable: boolean):void {}
  deleteField(collection_name: string, document_id: string, key: string):void {}
  changeFieldValue(collection_name: string, document_id: string, key: string, new_value: boolean|string|number, traversable: boolean):void {}
  changeFieldName(collection_name: string, document_id: string, old_key: string, new_key: string):void {} 
  getCollection(name: string):Set<Map<string, string|number|boolean>> {return new Set<Map<string, string|number|boolean>>()}
  getDocument(id: string, collection_name: string):Map<string, string|number|boolean> {return new Map<string, string|number|boolean>()}
  getFieldValue(collection_name: string, document_id: string, key: string):string|number|boolean {return 0} 
}

class Cursor {
  constructor(
    private blocksToDo: Array<number>,
    private btreeZeroBlock: number, 
  ){
    //blocksToDo.push(btreeZeroBlock.rootNode)
  }
  next():string|number {return 0}
  hasNext():boolean {return this.blocksToDo.length>0}
}

/** Questions to be answered
 * - What happens on commit when active cursor's data/objects is changed by the commit? -> CURSOR SHOULD UPDATE TOO
 * - Best way to store all data in the one file using `freeblockfile.mts`? -> SEE FILE LAYOUT
 * 
 */