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

  // Assignment:

  async createDocument(document_id: string, collection_name: string, key_traversable_value_pairs: Map<string, number | string | boolean>){} 
  async deleteDocument(document_id: string, collection_name: string){} 
  async createCursor(collection_name: string, key: string, start_value: boolean  | number | string){}
  async commit(){}

  // Potential extra:
  // ILIAS: many of these seem to be quite important in the essential functioning of the system so not very potential I think
  /**
  async deleteCollection(name: string){}
  async changeCollectionName(old_collection_name: string, new_collection_name: string){} 
  async changeDocumentId(collection_name: string, old_document_id: string, new_document_id: string){}
  async addField(collection_name: string, document_id: string, key: string, value: boolean | string | number, traversable: boolean){}
  async deleteField(collection_name: string, document_id: string, key: string){}
  async changeFieldValue(collection_name: string, document_id: string, key: string, new_value: boolean | string | number, traversable: boolean){}
  async changeFieldName(collection_name: string, document_id: string, old_key: string, new_key: string){} 
  async getCollection(name: string){}
  async getDocument(id: string, collection_name: string){}
  async getFieldValue(collection_name: string, document_id: string, key: string){} 
   */
}

class Cursor {
  private constructor(
    private blocksToDo: Array<number>,
    private btreeZeroBlock: number, 
  ){
    //blocksToDo.push(btreeZeroBlock.rootNode)
  }
  next(){}
  hasNext(): boolean{return this.blocksToDo.length>0}
}

/** Questions to be answered
 * - What happens on commit when active cursor's data/objects is changed by the commit? -> CURSOR SHOULD UPDATE TOO
 * - Best way to store all data in the one file using `freeblockfile.mts`? -> SEE FILE LAYOUT
 * 
 */