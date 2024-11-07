// author: Ward Van Nuffelen
// date: 2024-11-07

import { type File } from './mockfile.mjs';

export class Database {
  private constructor(
    private file: File,
    private recordsCount: number,
    private recordsListPosition: number,
  ) {}

  // Assignment:
  async createDocument(document_id: string, collection_name: string, key_traversable_value_pairs: Map<[string, boolean], number | string | boolean>){} 
  async deleteDocument(document_id: string, collection_name: string){} 
  async createCursor(collection_name: string, key: string){}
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
  constructor(){}
  next(){}
  hasNext(): boolean{return false}
}

/** Questions to be answered
 * - Do all active cursors get stored somewhere?
 * - What happens on commit when active cursor's data/objects is changed by the commit?
 * - What happens when creating a cursor? Does a btree get returned? Or just a Cursor object by which can be traversed?
 * - Best way to store all data in the one file using `freeblockfile.mts`?
 */