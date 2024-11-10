// author: Ward Van Nuffelen
// date: 2024-11-07

import type { InMemoryBlockFileMock } from './freeblockfile.mjs';

export class Database {
  private constructor(
    private file: InMemoryBlockFileMock, 
    /** File layout:
     * 1) First block: pointer to list of btrees (sorted by collection) + length of list of btrees , pointer to list of active Cursors (sorted by collection) + length of list of active Cursors
     * 2) List of btrees: store map of key:field-name and value:btree-root-node-pointer
     * 3) List of active Cursors: store all active Cursor objects
     */
  ) {

  }

  // Assignment:
  async createDocument(document_id: string, collection_name: string, key_traversable_value_pairs: Map<string, number | string | boolean>){} 
  async deleteDocument(document_id: string, collection_name: string){} 
  async createCursor(collection_name: string, key: string, start_value: boolean  | number | string){}
  async commit(){}

  // Potential extra:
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
 * - What happens on commit when active cursor's data/objects is changed by the commit?
 * - Best way to store all data in the one file using `freeblockfile.mts`?
 * 
 */