// @author: Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date: 2024-11-26

import {
  BLOCK_SIZE,
  InMemoryBlockFileMock,
  PageTableFile,
  type BlockFile,
  type VirtualAddress,
} from './freeblockfile.mjs';
import { BTree } from './btree.mjs';
import { StringVAConfig, DocumentBTreeConfig, FieldBTreeConfig } from './btreeconfigs.mjs';
import { bytesToPointer, pointerToBytes } from './utils.mjs';
import { type ByteString } from './bytestring.mjs';
import { type File } from './file.mjs';

/**
 * Type for values of Field objects
 */
export type Value = string | boolean | number;
export interface FieldBTreeKey {
  value: Value;
  id: Value;
}
/**
 * Interface for collections of a database
 */
export interface Collection {
  name: string;
  documents: Set<Document>;
}

/**
 * Interface for key of Field BTrees
 */
export interface FieldBTreeKey {
  value: Value;
  id: Value;
}

/**
 * Interface for key of Field BTrees
 */
export interface FieldBTreeKey {
  value: Value;
  id: Value;
}
/**
 * Interface for Fields
 * Non-traversable Fields have a name starting with "_".
 * If name doesn't start with "_", it is assumed the Field is traversable
 */

export interface Field {
  name: string;
  value: Value;
}
/**
 * Type for Documents
 */
export type Document = Set<Field>;
/**
 * Interface for Collections
 */
export interface Collection {
  name: string;
  documents: Set<Document>;
}
// following values aren't definite, should be discussed
// /!\ THESE VALUES SHOULD BE USED IN IMPLEMENTATION TO ENSURE LENGTH OF THESE THINGS IS ENSURED
export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_KEY = 20;
export const MAXIMUM_LENGTH_FIELD_VALUE = 100;
export const MAXIMUM_LENGTH_SERIALIZED_DOCUMENT = BLOCK_SIZE; // Documents currently constraint to 1 block
export const VIRTUAL_ADDRESS_LENGTH = 8;

export class Database {
  /**
   * Creates an instance of the DataBase class
   *
   * @param file an empty file where (see below) all collections and their BTrees will be stored
   */
  private file: BlockFile;
  private mockCollections: Set<Collection> = new Set<Collection>(); // Delete this in non mock final version
  private constructor(file: BlockFile) {
    this.file = file;
  }
  /**
   * Opens a file stored database, the file is expected to be formatted accordingly, i.e. created with Database.create()
   *
   * @param file A File instance in which the database is stored
   * @returns The Database object
   */
  public static async open(file: File): Promise<Database> {
    const blockFile = await PageTableFile.open(file);
    return new Database(blockFile);
  }
  /**
   * Create empty collections in the database
   *
   * @param collectionName Name of the to be created empty collection
   */
  public async createEmptyCollection(collectionName: string): Promise<void> {
    if (collectionName.length === 0 || collectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME) {
      throw new Error(
        `Invalid collection name. Must be non-empty and less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters.`,
      );
    }
    const collectionsBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, 0);
    if ((await collectionsBTree.get(collectionName)) !== undefined) {
      throw new Error('Collection with this name already exists.');
    }
    const collectionZeroBlockAddress = await this.file.alloc();
    await collectionsBTree.insert(collectionName, collectionZeroBlockAddress);
    const documentBTreeRoot = pointerToBytes(await this.file.alloc());
    await this.file.write(collectionZeroBlockAddress, documentBTreeRoot);
    const indexBTreeRoot = pointerToBytes(await this.file.alloc());
    await this.file.write(collectionZeroBlockAddress, indexBTreeRoot);
    return;
  }
  /**
   * Creates a document
   *
   * @param document has field "id" which is unique within the collection
   * @param collectionName if a collection with this name exists, it is added to that collection. If not, a new collection is made.
   */
  public async createDocument(document: Document, collectionName: string): Promise<void> {
    const idField = Array.from(document).find((field) => field.name === 'id');
    if (idField === undefined) {
      throw new Error('Document must contain an "id" field.');
    }
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    // Check if document id is unique
    const docId = idField.value;
    if ((await documentBTree.get(docId)) !== undefined) {
      throw new Error(`A document with the ID "${docId}" already exists in the collection "${collectionName}".`);
    }
    // Store document and update document b-tree
    const documentBlockAddress = await this.file.alloc();
    const serializedDocument = JSON.stringify(Array.from(document));
    if (serializedDocument.length > MAXIMUM_LENGTH_SERIALIZED_DOCUMENT) {
      throw new Error('Document exceeds maximum allowed size.');
    }
    await this.file.write(documentBlockAddress, Buffer.from(serializedDocument) as ByteString);
    await documentBTree.insert(docId, documentBlockAddress);
    // Handle traversable fields
    for (const field of document) {
      if (field.name.length === 0) throw new Error('Field name should have length greater than 0');
      if (field === undefined) throw new Error('HOW CAN THIS BE UNDEFINED');
      if (field.name === undefined) throw new Error('HOW CAN THIS BE UNDEFINED');
      if (field.value === undefined) throw new Error('HOW CAN THIS BE UNDEFINED');
      if (!field.name.startsWith('_')) {
        let fieldBTreeAddress = await indexBTree.get(field.name);
        // Check if field already exists
        if (fieldBTreeAddress === undefined) {
          fieldBTreeAddress = await this.file.alloc();
          await indexBTree.insert(field.name, fieldBTreeAddress);
        }
        const fieldBTree = new BTree<FieldBTreeKey, VirtualAddress>(
          new FieldBTreeConfig(),
          this.file,
          fieldBTreeAddress,
        );

        // Add field value and document pointer to Field BTree
        const fieldKey: FieldBTreeKey = { value: field.value, id: docId };
        const fieldValue: VirtualAddress = documentBlockAddress;
        await fieldBTree.insert(fieldKey, fieldValue);
      }
    }
    return;
  }
  /**
   * Deletes a document
   *
   * @param documentId collection has to contain document with this id value
   * @param collectionName collection with this name has to exist
   */
  public async deleteDocument(documentId: Value, collectionName: string): Promise<void> {
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    const documentBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentBTree.get(documentId);
    const document = await this.deleteDocumentFromAddress(
      documentBTree,
      documentId,
      collectionName,
      documentAddressInFile,
    );
    // Remove references in Field BTrees
    let idValue: Value;
    for (const field of document) {
      if (field.name === 'id') {
        idValue = field.value;
        break;
      }
    }
    for (const field of document) {
      if (!field.name.startsWith('_')) {
        const fieldBTreeData = (await indexBTree.get(field.name)) as VirtualAddress;
        const fieldBTree = new BTree<FieldBTreeKey, VirtualAddress>(new FieldBTreeConfig(), this.file, fieldBTreeData);
        const key: FieldBTreeKey = { id: idValue!, value: field.value };
        await fieldBTree.remove(key);
      }
    }
    return;
  }

  private async deleteDocumentFromAddress(
    documentBTree: BTree<Value, VirtualAddress>,
    documentId: Value,
    collectionName: string,
    documentAddressInFile?: VirtualAddress,
  ): Promise<Document> {
    if (documentAddressInFile === undefined) {
      throw new Error(`Document with ID "${documentId}" does not exist in collection "${collectionName}".`);
    }
    // Load document
    const serializedDocument = await this.file.read(documentAddressInFile);
    await this.file.free(documentAddressInFile);
    const document: Document = new Set(JSON.parse(serializedDocument.toString()) as Field[]);
    await documentBTree.remove(documentId);
    return document;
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
    collectionName: string,
    fieldName: string,
    startValue?: FieldBTreeKey,
    traversingOrder?: boolean,
  ): Promise<Cursor> {
    if (fieldName.startsWith('_')) throw new Error(`Cursor objects van only be made of traversable Fields`);

    // Find zero block of the Collection with given name
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = (await collectionsBTree.get(collectionName))!;
    if (collectionZeroBlockAddress === undefined)
      throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    // Check if Field is traversable, if so: already do the BTree logic to check whether or not Field exists in the given Collection
    const indexBTreeRoot = bytesToPointer(
      collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2),
    );
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = indexBTree.get(fieldName);
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, indexBTreeRoot);

    if (startValue === undefined) return Promise.resolve(new Cursor(collectionName, fieldBTree, this, true));
    if (traversingOrder === undefined)
      return Promise.resolve(new Cursor(collectionName, fieldBTree, this, true, startValue));
    return Promise.resolve(new Cursor(collectionName, fieldBTree, this, traversingOrder, startValue));
  }

  private async getIndexBTreeRoot(collectionName: string) {
    if (collectionName.length === 0 || collectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME)
      throw new Error(`Collection name "${collectionName}" isn't within the length parameters`);
    // Find zero block of the Collection with given name
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = (await collectionsBTree.get(collectionName))!;
    if (collectionZeroBlockAddress === undefined)
      throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);
    return bytesToPointer(collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2));
  }

  private async getDocumentBTreeRootAndIndexBTreeRoot(collectionName: string) {
    if (collectionName.length === 0 || collectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME)
      throw new Error(`Collection name "${collectionName}" isn't within the length parameters`);
    // Find zero block of the Collection with given name
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = (await collectionsBTree.get(collectionName))!;
    if (collectionZeroBlockAddress === undefined)
      throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    const indexBTreeRoot = bytesToPointer(
      collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2),
    );
    const documentBTreeRoot = bytesToPointer(collectionZeroBlockData.subarray(0, VIRTUAL_ADDRESS_LENGTH));
    return [documentBTreeRoot, indexBTreeRoot];
  }

  /**
   * Commit the changes made
   */
  public async commit(): Promise<void> {
    return await this.file.commit();
  }

  // functions not in assignment
  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(collectionName: string): Promise<void> {
    const collectionsBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = await collectionsBTree.get(collectionName);
    if (collectionZeroBlockAddress === undefined)
      throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);
    const documentBTreeRoot = collectionZeroBlockData.readUIntLE(0, VIRTUAL_ADDRESS_LENGTH);
    const indexBTreeRoot = collectionZeroBlockData.readUIntLE(VIRTUAL_ADDRESS_LENGTH, 2 * VIRTUAL_ADDRESS_LENGTH);
    const documentBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file, documentBTreeRoot);

    let retrievedFromDocumentBTree = await documentBTree.next();
    while (retrievedFromDocumentBTree !== undefined) {
      const currentId = retrievedFromDocumentBTree[0];
      const currentAddress = retrievedFromDocumentBTree[1];
      const hint = retrievedFromDocumentBTree[2];
      await this.deleteDocumentFromAddress(documentBTree, currentId, collectionName, currentAddress);
      retrievedFromDocumentBTree = await documentBTree.next(currentId, hint);
    }
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    let retrievedFromIndexBTree = await indexBTree.next();
    while (retrievedFromIndexBTree !== undefined) {
      const currentName = retrievedFromIndexBTree[0];
      const currentAddress = retrievedFromIndexBTree[1];
      const hint = retrievedFromIndexBTree[2];
      await this.deleteFieldBTree(currentAddress);
      retrievedFromIndexBTree = await indexBTree.next(currentName, hint);
    }
    await this.deleteIndexBTree(indexBTreeRoot);
    await this.file.free(collectionZeroBlockAddress);
    await collectionsBTree.remove(collectionName);
    return;
  }

  private async deleteFieldBTree(root: VirtualAddress) {
    const fieldBTree = new BTree<FieldBTreeKey, VirtualAddress>(new FieldBTreeConfig(), this.file, root);
    let retrievedFromBTree = await fieldBTree.next();
    while (retrievedFromBTree !== undefined) {
      const currentToRemove = retrievedFromBTree[0];
      await fieldBTree.remove(currentToRemove);
      const hint = retrievedFromBTree[2];
      retrievedFromBTree = await fieldBTree.next(currentToRemove, hint);
    }
    await this.file.free(root);
  }

  private async deleteIndexBTree(root: VirtualAddress) {
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, root);
    let retrievedFromBTree = await indexBTree.next();
    while (retrievedFromBTree !== undefined) {
      const currentToRemove = retrievedFromBTree[0];
      await indexBTree.remove(currentToRemove);
      const hint = retrievedFromBTree[2];
      retrievedFromBTree = await indexBTree.next(currentToRemove, hint);
    }
    await this.file.free(root);
  }

  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  public async renameCollection(oldCollectionName: string, newCollectionName: string): Promise<void> {
    if (newCollectionName.length === 0 || newCollectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME) {
      throw new Error(
        `Invalid new collection name. Must be non-empty and less than or equal to ${MAXIMUM_LENGTH_COLLECTION_NAME} characters.`,
      );
    }
    const collectionsBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, 0);
    if (collectionsBTree.get(newCollectionName) !== undefined) {
      throw new Error('Collection with this new name already exists.');
    }
    const collectionZeroBlockAddress = await collectionsBTree.get(oldCollectionName);
    await collectionsBTree.remove(oldCollectionName);
    await collectionsBTree.insert(newCollectionName, collectionZeroBlockAddress!);
    return;
  }
  /**
   * Add a field to a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param field field to add to the document with given id of the given collection
   */
  public async addField(collectionName: string, documentId: Value, field: Field): Promise<void> {
    if (field.name === 'id')
      throw new Error(`Name of Field that has to be added cannot be "id", all Documents already have this Field`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);

    // Load document
    const dataRetreivedFromAddress = await this.file.read(documentAddressInFile);
    const document: Document = new Set(JSON.parse(dataRetreivedFromAddress.toString()) as Field[]);
    if (document.has(field))
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" already has a Field with name "${field.name}" and value "${field.value}"`,
      );
    document.add(field);
    const serializedDocument = JSON.stringify(Array.from(document));
    if (serializedDocument.length > MAXIMUM_LENGTH_SERIALIZED_DOCUMENT) {
      throw new Error('Document exceeds maximum allowed size.');
    }
    await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);

    // Find/Create Field BTree
    if (field.name.startsWith('_')) return;
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(field.name);
    if (fieldBTreeRoot !== undefined) {
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      await fieldBTree.insert({ value: field.value, id: documentId }, 0);
    } else {
      const fieldBTreeRoot = await this.file.alloc(VIRTUAL_ADDRESS_LENGTH);
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      await fieldBTree.insert({ value: field.value, id: documentId }, 0);
      await indexBTree.insert(field.name, fieldBTreeRoot);
    }
    return;
  }
  /**
   * Delete a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this key name has to exist
   */
  public async deleteField(collectionName: string, documentId: Value, fieldName: string): Promise<void> {
    if (fieldName === 'id') throw new Error(`Field with name "id" cannot be deleted`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    const dataRetreivedFromAddress = await this.file.read(documentAddressInFile);
    const document: Document = new Set(JSON.parse(dataRetreivedFromAddress.toString()) as Field[]);

    let fieldFromDocument: Field | undefined = undefined;
    let fieldFound = false;
    for (const field of document) {
      if (field.name === fieldName) {
        fieldFromDocument = field;
        fieldFound = true;
        document.delete(fieldFromDocument);
        const serializedDocument = JSON.stringify(Array.from(document));
        await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);
        break;
      }
    }
    if (!fieldFound)
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    if (fieldName.startsWith('_')) return;
    if (fieldFromDocument === undefined) throw new Error(`This should not be possible`);
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: fieldFromDocument.value, id: documentId });
    return;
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
    if (fieldName === 'id') throw new Error(`Value of Field with name "id" cannot be changed`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    const dataRetreivedFromAddress = await this.file.read(documentAddressInFile);
    const document: Document = new Set(JSON.parse(dataRetreivedFromAddress.toString()) as Field[]);
    let fieldFromDocument: Field | undefined = undefined;
    let fieldFound = false;
    for (const field of document) {
      if (field.name === fieldName) {
        fieldFromDocument = field;
        fieldFound = true;
        document.delete(fieldFromDocument);
        const newField = fieldFromDocument;
        newField.value = newValue;
        document.add(newField);
        const serializedDocument = JSON.stringify(Array.from(document));
        if (serializedDocument.length > MAXIMUM_LENGTH_SERIALIZED_DOCUMENT) {
          throw new Error('Document exceeds maximum allowed size.');
        }
        await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);
        break;
      }
    }
    if (!fieldFound)
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    if (fieldName.startsWith('_')) return;
    if (fieldFromDocument === undefined) throw new Error(`This shouldn't be possible`);
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);

    const newField = fieldFromDocument;
    newField.value = newValue;
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: fieldFromDocument.value, id: documentId });
    await fieldBTree.insert({ value: newField.value, id: documentId }, 0);
    return;
  }
  /**
   * Rename all fields with given field name of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param oldFieldName field with this name has to exist
   * @param newFieldName new name of the given field
   */
  // low prio
  public async renameTraversableFields(
    collectionName: string,
    oldFieldName: string,
    newFieldName: string,
  ): Promise<void> {
    if (oldFieldName.startsWith('_')) throw new Error(`Given Field is a non-traversable Field`);
    if (oldFieldName === 'id') throw new Error(`Field "id" cannot be renamed`);
    if (newFieldName === 'id') throw new Error(`Field cannot be renamed to "id"`);

    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(oldFieldName);
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${oldFieldName}" doesn't exist`);
    await indexBTree.remove(oldFieldName);
    await indexBTree.insert(newFieldName, fieldBTreeRoot);

    // Change name in all Documents
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    let retrievedFromBTree = await fieldBTree.next();
    while (retrievedFromBTree !== undefined) {
      const keyFromBTree = retrievedFromBTree[0];
      const hint = retrievedFromBTree[2];
      const documentId = keyFromBTree.id;
      retrievedFromBTree = await fieldBTree.next(keyFromBTree, hint);

      // Find document with given id in BTree of all documents
      const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
      const documentAddressInFile = await documentsBTree.get(documentId);
      if (documentAddressInFile === undefined)
        throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);

      // Load document
      const dataRetreivedFromAddress = await this.file.read(documentAddressInFile);
      const document: Document = new Set(JSON.parse(dataRetreivedFromAddress.toString()) as Field[]);
      let fieldFromDocument: Field;
      let fieldFound = false;
      for (const field of document) {
        if (field.name === oldFieldName) {
          fieldFromDocument = field;
          fieldFound = true;
          document.delete(fieldFromDocument);
          const newField = fieldFromDocument;
          newField.name = newFieldName;
          document.add(newField);
          const serializedDocument = JSON.stringify(Array.from(document));
          if (serializedDocument.length > MAXIMUM_LENGTH_SERIALIZED_DOCUMENT) {
            throw new Error('Document exceeds maximum allowed size.');
          }
          await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);
          break;
        }
      }
      if (!fieldFound)
        throw new Error(
          `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${oldFieldName}"`,
        );
    }
    return;
  }

  /**
   * Get a representation of the whole DataBase
   *
   * @returns a set of collections
   */
  public async getDatabase(): Promise<Set<Collection>> {
    const result = new Set<Collection>();
    for (const collectionName of await this.getCollectionNames()) {
      result.add(await this.getCollection(collectionName));
    }
    return result;
  }

  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(): Promise<Set<string>> {
    const result = new Set<string>();
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      result.add(collectionKeyValue[0]);
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0]);
    }

    return result;
  }

  /**
   *
   * @param documentAddress Address of the document, has to be block aligned with current implementation
   */
  private async addressToDocument(documentAddress: VirtualAddress): Promise<Document> {
    const result: Document = new Set<Field>();
    const sector = (await this.file.read(documentAddress)).toString();
    const doc = JSON.parse(sector) as Record<string, Value>;
    for (const key of Object.keys(doc)) {
      const field = { name: key, value: doc[key] } as Field;
      result.add(field);
    }
    return result;
  }

  private async getDocumentBTree(collectionName: string): Promise<BTree<Value, VirtualAddress>> {
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    const collectionZeroBlock = await collectionsBTree.get(collectionName);
    if (collectionZeroBlock === undefined) {
      throw new Error('Collection with given name not found');
    }

    // get the address of BTree of Documents
    const locationBytes = await this.file.read(collectionZeroBlock, 8); //Virtual Address Length /!\
    const documentsBTreeAddress = bytesToPointer(locationBytes);
    const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, documentsBTreeAddress);
    return documentBTree;
  }

  /**
   * Get a representation of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @returns a collection
   */
  public async getCollection(collectionName: string): Promise<Collection> {
    /** TO DO:
     * check if collection exists using collection btree (error? if doesnt exist)
     * use implementation of `getDocument` for every document in the collection (use document "id" btree)
     */
    const collection: Collection = { name: collectionName, documents: new Set<Document>() };
    const documentBTree = await this.getDocumentBTree(collectionName);
    let documentKeyValue = await documentBTree.next();
    while (documentKeyValue !== undefined) {
      collection.documents.add(await this.addressToDocument(documentKeyValue[1]));
      documentKeyValue = await documentBTree.next(documentKeyValue[0]);
    }

    return collection;
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentId document with this id has to exist
   * @param collectionName collection with this name has to exist
   * @returns a document
   */
  public async getDocument(documentId: Value, collectionName: string): Promise<Document> {
    const documentBTree = await this.getDocumentBTree(collectionName);
    const documentKeyValue = await documentBTree.get(documentId);
    if (documentKeyValue === undefined) {
      throw new Error('Document with given Id not found in given Collection');
    }
    const document = await this.addressToDocument(documentKeyValue);
    return document;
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
    /** TO DO:
     * use implementation of `getDocument` to get to document
     * instead of returning document, return right field
     *
     * /!\ Q: Do we differentiate between traversable and non-traversable Fields?
     * >> I.e. is it maybe more efficient to implement this differently for traversable Fields becaue we have access to the BTree where the value is stored?
     * >>>> I think this is fine, the amount of memory accesses is the same anyways.
     */
    const doc = await this.getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        const result: Field = { name: field.name, value: field.value };
        return result;
      }
    }
    throw new Error("Field with given name doesn't exist");
  }

  private async _getField(collectionName: string, documentId: Value, fieldName: string): Promise<Field> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    const doc = await this.getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        return Promise.resolve(field); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error("Field with given name doesn't exist");
  }
}

class Cursor {
  private collectionName: string;
  private btree: BTree<FieldBTreeKey, VirtualAddress>;
  private current?: FieldBTreeKey;
  private firstTimeRetrieving: boolean;
  private isDone: boolean;
  private hint: number | undefined;
  private traversingOrder: boolean; // true == next() ; false == prev()
  private database: Database; //make private once linter stops complaining
  /**
   * Creates an instance of the Cursor class
   *
   * @param btree the BTree object to traverse
   * @param startingValue value where traversing has to start
   * @param traversingOrder order in which to traverse ('true' is upwards of startingValue, 'false' is downwards of startingValue)
   * @param database the DB object for which the traversing has to be done
   */
  constructor(
    collectionName: string,
    btree: BTree<FieldBTreeKey, VirtualAddress>,
    database: Database,
    traversingOrder: boolean,
    startingValue?: FieldBTreeKey,
  ) {
    this.collectionName = collectionName;
    this.btree = btree;
    this.current = startingValue;
    this.firstTimeRetrieving = true;
    this.isDone = false;
    this.traversingOrder = traversingOrder;
    this.database = database;
    this.hint = undefined;
  }
  /**
   * @returns undefined if the Cursor is done traversing, otherwise returns the Document containing the value of the current node to where the Cursor points
   */
  public async retrieveDocument(): Promise<Document | undefined> {
    // make function "getDataAtAddress"
    if (this.isDone) return undefined;
    if (this.firstTimeRetrieving) await this.advanceCursor();
    if (this.isDone) return undefined;
    if ((await this.btree.get(this.current!)) === undefined) throw new Error('Value undefined');
    const documentId = this.current!.id;
    return await this.database.getDocument(documentId, this.collectionName);
  }
  /**
   * Advance the Cursor
   * @returns true if has a next value, returns false if traversing has ended
   */
  public async advanceCursor(): Promise<boolean> {
    let next = undefined;
    if (this.traversingOrder) {
      next = await this.btree.next(this.current, this.hint);
    } else {
      next = await this.btree.prev(this.current, this.hint);
    }
    if (next === undefined) {
      this.isDone = true;
      return false;
    } else {
      this.current = next[0];
      this.hint = next[2];
      return true;
    }
  }
  /**
   * Inidicates whether or not the Cursor is done traversing or not
   */
  public isDoneTraversing(): boolean {
    return this.isDone;
  }
}
