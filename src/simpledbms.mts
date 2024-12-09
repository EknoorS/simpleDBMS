// @author: Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date: 2024-12-6

import { BLOCK_SIZE, PageTableFile, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';
import { BTree } from './btree.mjs';
import { StringVAConfig, DocumentBTreeConfig, FieldBTreeConfig } from './btreeconfigs.mjs';
import { bytesToPointer, pointerToBytes } from './utils.mjs';
import { type ByteString } from './bytestring.mjs';
import { type File } from './file.mjs';

/**
 * Type for values of Field objects
 */
export type Value = string | boolean | number;
/**
 * Type for collections of a database
 */
export type Collection = { name: string; documents: Set<Document> };
/**
 * Type for key of Field BTrees
 */
export type FieldBTreeKey = { value: Value; id: Value };
/**
 * Type for Fields
 * Non-traversable Fields have a name starting with "_".
 * If name doesn't start with "_", it is assumed the Field is traversable
 */
export type Field = { name: string; value: Value };
/**
 * Type for Documents
 */
export type Document = Set<Field>;

// /!\ following values aren't definite, should be discussed /!\
export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_NAME = 20;
export const MAXIMUM_LENGTH_FIELD_VALUE = 64;
export const MAXIMUM_LENGTH_SERIALIZED_DOCUMENT = BLOCK_SIZE; // Documents currently constraint to 1 block
export const VIRTUAL_ADDRESS_LENGTH = 8;

export class Database {
  private file: BlockFile;
  /**
   * Creates an instance of the DataBase class
   *
   * @param file an empty file where all collections and their BTrees will be stored
   */
  private constructor(file: BlockFile) {
    this.file = file;
  }
  /* Open Database */
  /**
   * Opens a file stored database
   *
   * @param file A File instance in which the database is stored
   * @returns The Database object
   */
  public static openFromBlockfile(blockFile: BlockFile): Database {
    return new Database(blockFile);
  }
  /**
   * Opens a file stored database
   *
   * @param file A File instance in which the database is stored
   * @returns The Database object
   */
  public static async open(file: File): Promise<Database> {
    const blockFile = await PageTableFile.open(file);
    return new Database(blockFile);
  }
  /* Collection-level methods */
  /**
   * Create empty collections in the database
   *
   * @param collectionName Name of the to be created empty collection
   */
  public async createEmptyCollection(collectionName: string): Promise<void> {
    this.validateCollectionName(collectionName);
    const collectionsBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = await this.file.alloc();
    await collectionsBTree.insert(collectionName, collectionZeroBlockAddress);
    const documentBTreeRoot = pointerToBytes(await this.file.alloc());
    const indexBTreeRoot = pointerToBytes(await this.file.alloc());
    await this.file.write(
      collectionZeroBlockAddress,
      Buffer.concat([documentBTreeRoot as Buffer, indexBTreeRoot as Buffer]) as ByteString,
    );
  }
  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(collectionName: string): Promise<void> {
    this.validateCollectionName(collectionName);
    const collectionsBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = await collectionsBTree.get(collectionName);
    if (collectionZeroBlockAddress === undefined)
      throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);
    const documentBTreeRoot = collectionZeroBlockData.readDoubleLE(0);
    const indexBTreeRoot = collectionZeroBlockData.readDoubleLE(VIRTUAL_ADDRESS_LENGTH);
    const documentBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file, documentBTreeRoot);

    let retrievedFromDocumentBTree = await documentBTree.next();
    while (retrievedFromDocumentBTree !== undefined) {
      const [currentId, currentAddress] = retrievedFromDocumentBTree;
      await this.deleteDocumentFromAddress(documentBTree, currentId, collectionName, currentAddress);
      retrievedFromDocumentBTree = await documentBTree.next(currentId);
    }
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    let retrievedFromIndexBTree = await indexBTree.next();
    while (retrievedFromIndexBTree !== undefined) {
      const [currentName, currentAddress, hint] = retrievedFromIndexBTree;
      await this.deleteFieldBTree(currentAddress);
      // deleteFieldBTree doesn't change indexBTree
      retrievedFromIndexBTree = await indexBTree.next(currentName, hint);
    }
    await this.deleteIndexBTree(indexBTreeRoot);
    await this.file.free(collectionZeroBlockAddress);
    await collectionsBTree.remove(collectionName);
  }
  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  public async renameCollection(oldCollectionName: string, newCollectionName: string): Promise<void> {
    this.validateCollectionName(oldCollectionName);
    this.validateCollectionName(newCollectionName);
    const collectionsBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = await collectionsBTree.get(oldCollectionName);
    if (!collectionZeroBlockAddress) {
      throw new Error('Collection with this old name does not exist.');
    }
    await collectionsBTree.insert(newCollectionName, collectionZeroBlockAddress);
    await collectionsBTree.remove(oldCollectionName);
  }
  /* Document-level methods */
  /**
   * Creates a document
   *
   * @param document has field "id" which is unique within the collection
   * @param collectionName if a collection with this name exists, it is added to that collection. If not, a new collection is made.
   */
  public async createDocument(document: Document, collectionName: string): Promise<void> {
    const fieldNames = new Set(Array.from(document).map((field) => field.name));
    if (!fieldNames.has('id')) {
      throw new Error('Document must contain an "id" field.');
    }
    if (fieldNames.size < document.size) {
      throw new Error('Document cannot contain multiple fields with the same name');
    }
    for (const field of document) {
      this.validateFieldName(field.name);
      this.validateFieldValue(field.value);
    }

    const idField = Array.from(document).filter((field) => field.name === 'id')[0];
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    // Check if document id is unique
    const docId = idField.value;
    if ((await documentBTree.get(docId)) !== undefined) {
      throw new Error(
        `A document with the ID "${docId}" already exists in the collection "${collectionName}", ID should be unique.`,
      );
    }
    // Store document and update document b-tree
    const documentBlockAddress = await this.file.alloc();
    const serializedDocument = JSON.stringify(Array.from(document)) + '\x00';
    this.validateLengthSerializedDocument(serializedDocument);
    await this.file.write(documentBlockAddress, Buffer.from(serializedDocument) as ByteString);
    await documentBTree.insert(docId, documentBlockAddress);
    // Handle traversable fields
    for (const field of document) {
      if (!field.name.startsWith('_')) {
        let fieldBTreeAddress = await indexBTree.get(field.name);
        // Check if field already exists
        if (fieldBTreeAddress === undefined) {
          fieldBTreeAddress = await this.file.alloc();
          await indexBTree.insert(field.name, fieldBTreeAddress);
        }
        const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, fieldBTreeAddress);
        // Add field value and document pointer to Field BTree
        const fieldKey: FieldBTreeKey = { value: field.value, id: docId };
        await fieldBTree.insert(fieldKey);
      }
    }
  }
  /**
   * Deletes a document
   *
   * @param documentId collection has to contain document with this id value
   * @param collectionName collection with this name has to exist
   */
  public async deleteDocument(documentId: Value, collectionName: string): Promise<void> {
    this.validateCollectionName(collectionName);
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
    for (const field of document) {
      if (!field.name.startsWith('_')) {
        const fieldBTreeDAddress = (await indexBTree.get(field.name)) as VirtualAddress;
        const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, fieldBTreeDAddress);
        const key: FieldBTreeKey = { id: documentId, value: field.value };
        await fieldBTree.remove(key);
        // TO DO: if(fieldBTree.isEmpty()) {fieldBTree.free(); this.file.free(fieldBTreeAddress)}
      }
    }
  }
  /**
   * Add a field to a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param field field to add to the document with given id of the given collection
   */
  public async addField(collectionName: string, documentId: Value, field: Field): Promise<void> {
    this.validateCollectionName(collectionName);
    this.validateFieldName(field.name);
    this.validateFieldValue(field.value);
    if (field.name === 'id')
      throw new Error(`Name of Field that has to be added cannot be "id", all Documents already have this Field`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);

    // Load document
    const document: Document = await this.addressToDocument(documentAddressInFile);
    for (const docField of document) {
      if (field.name === docField.name) {
        throw new Error(
          `Document with id "${documentId}" in Collection with name "${collectionName}" already has a Field with name "${docField.name}" and value "${docField.value}"`,
        );
      }
    }
    document.add(field);
    const serializedDocument = JSON.stringify(Array.from(document)) + '\x00';
    this.validateLengthSerializedDocument(serializedDocument);
    await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);

    // Find/Create Field BTree
    if (field.name.startsWith('_')) return;
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(field.name);
    if (fieldBTreeRoot !== undefined) {
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      await fieldBTree.insert({ value: field.value, id: documentId });
    } else {
      const fieldBTreeRoot = await this.file.alloc(VIRTUAL_ADDRESS_LENGTH);
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      await fieldBTree.insert({ value: field.value, id: documentId });
      await indexBTree.insert(field.name, fieldBTreeRoot);
    }
  }
  /**
   * Delete a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this key name has to exist
   */
  public async deleteField(collectionName: string, documentId: Value, fieldName: string): Promise<void> {
    this.validateCollectionName(collectionName);
    this.validateFieldName(fieldName);
    if (fieldName === 'id') throw new Error(`Field with name "id" cannot be deleted`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    const document: Document = await this.addressToDocument(documentAddressInFile);

    let fieldFromDocument: Field | undefined = undefined;
    let fieldFound = false;
    for (const field of document) {
      if (field.name === fieldName) {
        fieldFromDocument = field;
        fieldFound = true;
        document.delete(fieldFromDocument);
        const serializedDocument = JSON.stringify(Array.from(document)) + '\x00';
        await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);
        break;
      }
    }
    if (!fieldFound)
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    if (fieldName.startsWith('_')) return;
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    /* c8 ignore next unreachable */
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: fieldFromDocument!.value, id: documentId });
  }
  /* Field-level methods */
  /**
   * Change value of a given field of a given document of a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param fieldName field with this name has to exist
   * @param newValue new value of the given field
   */
  public async changeFieldValue(
    collectionName: string,
    documentId: Value,
    fieldName: string,
    newValue: boolean | string | number,
  ): Promise<void> {
    this.validateCollectionName(collectionName);
    this.validateFieldName(fieldName);
    this.validateFieldValue(newValue);
    if (fieldName === 'id') throw new Error(`Value of Field with name "id" cannot be changed`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    const document: Document = await this.addressToDocument(documentAddressInFile);
    let fieldFromDocument: Field | undefined = undefined;
    let fieldFound = false;
    for (const field of document) {
      if (field.name === fieldName) {
        fieldFromDocument = field;
        fieldFound = true;
        document.delete(fieldFromDocument);
        const newField = { name: fieldFromDocument.name, value: fieldFromDocument.value };
        newField.value = newValue;
        document.add(newField);
        const serializedDocument = JSON.stringify(Array.from(document)) + '\x00';
        this.validateLengthSerializedDocument(serializedDocument);
        await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);
        break;
      }
    }
    if (!fieldFound)
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    if (fieldName.startsWith('_')) return;
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    /* c8 ignore next unreachable */
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const newField = { name: fieldFromDocument!.name, value: fieldFromDocument!.value };
    newField.value = newValue;
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: fieldFromDocument!.value, id: documentId });
    await fieldBTree.insert({ value: newField.value, id: documentId });
  }
  /**
   * Rename all fields with given field name of a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param oldFieldName field with this name has to exist
   * @param newFieldName new name of the given field
   */
  public async renameTraversableFields(
    collectionName: string,
    oldFieldName: string,
    newFieldName: string,
  ): Promise<void> {
    this.validateCollectionName(collectionName);
    if (oldFieldName.startsWith('_')) throw new Error(`Given Field is a non-traversable Field`);
    if (oldFieldName === 'id') throw new Error(`Field "id" cannot be renamed`);
    if (newFieldName === 'id') throw new Error(`Field cannot be renamed to "id"`);
    this.validateFieldName(oldFieldName);
    this.validateFieldName(newFieldName);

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
      /* c8 ignore next 2 */
      if (documentAddressInFile === undefined)
        throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);

      // Load document
      const document: Document = await this.addressToDocument(documentAddressInFile);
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
          const serializedDocument = JSON.stringify(Array.from(document)) + '\x00';
          this.validateLengthSerializedDocument(serializedDocument);
          await this.file.write(documentAddressInFile, Buffer.from(serializedDocument) as ByteString);
          break;
        }
      }
      /* c8 ignore next 4 unreachable */
      if (!fieldFound)
        throw new Error(
          `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${oldFieldName}"`,
        );
    }
  }
  /* Cursor */
  /**
   * Creates a Cursor object to traverse a certain field of a certain collection
   *
   * @param collectionName collection with this name has to exist
   * @param fieldName field name to traverse within documents of the collection
   * @param startValue value from which to start traversing (exclusive) TO DO: change to inclusive
   * @param endValue value where to end traversing (exclusive)
   * @param traversingOrder direction of where to traverse in (true == increasing ; false == decreasing)
   * @returns a Cursor object
   */
  public async createCursor(
    collectionName: string,
    fieldName: string,
    startValue?: FieldBTreeKey,
    endValue?: FieldBTreeKey,
    traversingOrder?: boolean,
    hint?: number,
  ): Promise<Cursor> {
    this.validateCollectionName(collectionName);
    if (fieldName.startsWith('_')) throw new Error(`Cursor objects can only be made of traversable Fields`);
    this.validateFieldName(fieldName);

    // Find zero block of the Collection with given name
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = await collectionsBTree.get(collectionName);
    if (collectionZeroBlockAddress === undefined)
      throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    // Check if Field is traversable, if so: already do the BTree logic to check whether or not Field exists in the given Collection
    const indexBTreeRoot = bytesToPointer(
      collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2),
    );
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    if (traversingOrder === undefined) traversingOrder = true;
    return new Cursor(collectionName, fieldBTree, this, hint, traversingOrder, startValue, endValue);
  }
  /* Commiting */
  /**
   * Commit the changes made
   */
  public commit(): Promise<void> {
    return this.file.commit();
  }
  /* Getters */
  /**
   * Get a representation of the whole DataBase
   *
   * @returns a set of collections
   */
  public async getDatabase(): Promise<Set<Collection>> {
    const result = new Set<Collection>();
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      const collectionName = collectionKeyValue[0];
      const documentBTree = await this.getDocumentBTree(collectionName);
      const documents = new Set<Document>();
      let documentKeyValue = await documentBTree!.next();
      while (documentKeyValue !== undefined) {
        documents.add(await this.addressToDocument(documentKeyValue[1]));
        const hint = documentKeyValue[2];
        documentKeyValue = await documentBTree!.next(documentKeyValue[0], hint);
      }
      result.add({ name: collectionName, documents });
      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    return result;
  }
  /**
   * Get a representation of a given collection
   *
   * @param collectionName name of the collection
   * @returns the collection with the given name, or undefined of it doesn't exist
   */
  public async getCollection(collectionName: string): Promise<Collection | undefined> {
    this.validateCollectionName(collectionName);
    const documentBTree = await this.getDocumentBTree(collectionName);
    if (documentBTree === undefined) {
      return undefined;
    }
    const documents = [];
    let documentKeyValue = await documentBTree.next();
    while (documentKeyValue !== undefined) {
      documents.push(this.addressToDocument(documentKeyValue[1]));
      const hint = documentKeyValue[2];
      documentKeyValue = await documentBTree.next(documentKeyValue[0], hint);
    }
    const documentSet = new Set(await Promise.all(documents));
    return { name: collectionName, documents: documentSet };
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentId id of the document
   * @param collectionName collection name, throws if this collection doesn't exist
   * @returns a document with the given id or undefined if it doesn't exist
   */
  public async getDocument(documentId: Value, collectionName: string): Promise<Document | undefined> {
    this.validateCollectionName(collectionName);
    const documentBTree = await this.getDocumentBTree(collectionName);
    if (documentBTree === undefined) {
      throw new Error("Collection with given name doesn't exist");
    }
    const documentKeyValue = await documentBTree.get(documentId);
    if (documentKeyValue === undefined) {
      return undefined;
    }
    const document = await this.addressToDocument(documentKeyValue);
    return document;
  }
  /**
   * Get a value of a given field of a given document in a given collection
   *
   * @param collectionName collection name, throws if this collection doesn't exist
   * @param documentId document id, throws if this document doesn't exist
   * @param fieldName field name
   * @returns the Field with fieldName, or undefined if the field doesn't exist within document
   */
  public async getField(collectionName: string, documentId: Value, fieldName: string): Promise<Field | undefined> {
    this.validateCollectionName(collectionName);
    this.validateFieldName(fieldName);
    const doc = await this.getDocument(documentId, collectionName);
    /* c8 ignore next unreachable */
    if (doc === undefined) throw new Error("Document with given name doesn't exist");
    for (const field of doc) {
      if (field.name === fieldName) {
        const result: Field = { name: field.name, value: field.value };
        return result;
      }
    }
    return undefined;
  }
  /**
   * Get a value of a given field of a given document
   * @param document document
   * @param fieldName field with this name has to exist
   * @returns a Field
   */
  public static getFieldOfDocument(document: Document, fieldName: string): Field {
    for (const field of document) {
      if (field.name === fieldName) {
        const result: Field = { name: field.name, value: field.value };
        return result;
      }
    }
    throw new Error("Field with given name doesn't exist");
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
      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    return result;
  }
  /* Visualize */
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  /* c8 ignore start */
  public async visualizeBTrees(): Promise<string> {
    let result = ``;
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    result += `Collection BTree\n`;
    result += await collectionsBTree.visualize();
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      const collectionName = collectionKeyValue[0];
      const collectionZeroBlockAddress = collectionKeyValue[1];
      if (collectionZeroBlockAddress === undefined)
        /* c8 ignore next */
        throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
      const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

      const indexBTreeRoot = bytesToPointer(
        collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2),
      );
      const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
      result += `Index BTree of Collection "${collectionName}"\n`;
      result += await indexBTree.visualize();
      const documentBTreeRoot = bytesToPointer(collectionZeroBlockData.subarray(0, VIRTUAL_ADDRESS_LENGTH));
      const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
      result += `Document BTree of Collection "${collectionName}"\n`;
      result += await documentBTree.visualize();

      const hint = collectionKeyValue[2];
      collectionKeyValue = await collectionsBTree.next(collectionKeyValue[0], hint);
    }
    return result;
  }
  /* c8 ignore end */
  /* Private methods - BTree helper functions */
  /**
   * Delete a BTree of a traversable Field
   * @param root of FieldBTree that has to be deleted
   */
  private async deleteFieldBTree(root: VirtualAddress) {
    const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, root);
    let retrievedFromBTree = await fieldBTree.next();
    while (retrievedFromBTree !== undefined) {
      const currentToRemove = retrievedFromBTree[0];
      await fieldBTree.remove(currentToRemove);
      retrievedFromBTree = await fieldBTree.next(currentToRemove);
    }
    // TO DO: if(!fieldBTree.isEmtpy()) throw new Error("This shouldn't be possible")
    // TO DO: fieldBTree.free()
    await this.file.free(root);
  }
  /**
   * Delete an index BTree containing all traversable Fields of the Collection
   * @param root of IndexBTree that has to be deleted
   */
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
   * @param collectionName name of the Collection whereof Document BTree & index BTree root have to be returned
   * @returns [root of BTree of Documents, root of index BTree of all traversable Fields of the Collection]
   */
  private async getDocumentBTreeRootAndIndexBTreeRoot(collectionName: string) {
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    const collectionZeroBlockAddress = await collectionsBTree.get(collectionName);
    if (collectionZeroBlockAddress === undefined)
      /* c8 ignore next */
      throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    const indexBTreeRoot = bytesToPointer(
      collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2),
    );
    const documentBTreeRoot = bytesToPointer(collectionZeroBlockData.subarray(0, VIRTUAL_ADDRESS_LENGTH));
    return [documentBTreeRoot, indexBTreeRoot];
  }
  /**
   *
   * @param collectionName name of collection
   * @returns BTree of collection with given name or undefined if it doesn't exist
   */
  private async getDocumentBTree(collectionName: string): Promise<BTree<Value, VirtualAddress> | undefined> {
    const collectionsBTree = new BTree(new StringVAConfig(), this.file, 0);
    const collectionZeroBlock = await collectionsBTree.get(collectionName);
    if (collectionZeroBlock === undefined) {
      return undefined;
    }
    // get the address of BTree of Documents
    const locationBytes = await this.file.read(collectionZeroBlock, VIRTUAL_ADDRESS_LENGTH);
    const documentsBTreeAddress = bytesToPointer(locationBytes);
    const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, documentsBTreeAddress);
    return documentBTree;
  }
  /* Private methods - Document helper functions */
  /**
   *
   * @param documentAddress Address of the document, has to be block aligned with current implementation
   */
  private async addressToDocument(documentAddress: VirtualAddress): Promise<Document> {
    const buf = await this.file.read(documentAddress);
    const endi = buf.indexOf(0);
    /* c8 ignore next unreachable */
    if (endi === -1) throw new Error('Invalid document format: Missing null terminator');
    const sector = buf.toString(undefined, 0, endi);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const doc = JSON.parse(sector);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    return new Set<Field>(doc);
  }
  /**
   * Delete a Document from a given address
   * @param documentBTree Document BTree
   * @param documentId Id of the Document to be deleted
   * @param collectionName Name of the Collection wherein the Document is located
   * @param documentAddressInFile Address of the Document in the file
   * @returns the deleted Document
   */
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
    const serializedDocument = await this.addressToDocument(documentAddressInFile);
    await this.file.free(documentAddressInFile);
    await documentBTree.remove(documentId);
    return serializedDocument;
  }
  /* Private methods - Validate input */
  private validateCollectionName(name: string): void {
    if (name.length === 0) throw new Error(`Invalid collection name. Must be non-empty. Received ""`);
    if (name.length > MAXIMUM_LENGTH_COLLECTION_NAME)
      throw new Error(
        `Invalid collection name. Must be less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters. Received "${name}"`,
      );
  }
  private validateFieldName(name: string): void {
    if (name.length === 0) throw new Error(`Invalid field name. Must be non-empty. Received ""`);
    if (name.length > MAXIMUM_LENGTH_FIELD_NAME)
      throw new Error(
        `Invalid collection name. Must be less than ${MAXIMUM_LENGTH_FIELD_NAME} characters. Received "${name}"`,
      );
  }
  private validateFieldValue(value: Value): void {
    if (typeof value === 'string') {
      if (value.length > MAXIMUM_LENGTH_FIELD_VALUE) throw new Error(`Field value too large. Received "${value}"`);
      if (value.length === 0) throw new Error(`Field value empty. Received ""`);
    }
  }
  private validateLengthSerializedDocument(stringifyOfDocument: string) {
    const length = Buffer.byteLength(stringifyOfDocument);
    if (length > MAXIMUM_LENGTH_SERIALIZED_DOCUMENT)
      throw new Error(`Document length exceeds maximum of ${MAXIMUM_LENGTH_SERIALIZED_DOCUMENT}. Received: ${length}}`);
  }
}

/**
 * Cursor class to traverse a certain traversable Field in a given Collection
 * Cursor objects can be obtained through the `createCursor()` method in class Database
 */
export class Cursor {
  private collectionName: string;
  private btree: BTree<FieldBTreeKey, void>;
  private current?: FieldBTreeKey;
  private end: FieldBTreeKey | undefined;
  private firstTimeRetrieving: boolean;
  private isDone: boolean;
  private hint: number | undefined;
  private traversingOrder: boolean; // true == next() ; false == prev()
  private database: Database;
  /**
   * Creates a Cursor object
   *
   * @param collectionName the name of the Collection that is traversed
   * @param btree the BTree object to traverse
   * @param database the DB object for which the traversing has to be done
   * @param traversingOrder order in which to traverse ('true' is increasing of startingValue, 'false' is decreasing of startingValue)
   * @param startingValue value where traversing has to start
   * @param endValue value where traversing has to end
   */
  constructor(
    collectionName: string,
    btree: BTree<FieldBTreeKey, void>,
    database: Database,
    hint: number | undefined,
    traversingOrder: boolean,
    startingValue?: FieldBTreeKey,
    endValue?: FieldBTreeKey,
  ) {
    this.collectionName = collectionName;
    this.btree = btree;
    this.current = startingValue;
    this.firstTimeRetrieving = true;
    this.isDone = false;
    this.traversingOrder = traversingOrder;
    this.database = database;
    this.hint = hint;
    this.end = endValue;
  }
  /**
   * @returns undefined if the Cursor is done traversing, otherwise returns the Document containing the value of the current node to where the Cursor points
   */
  public async retrieveDocument(): Promise<Document | undefined> {
    // make function "getDataAtAddress"
    if (this.isDone) return undefined;
    if (this.firstTimeRetrieving) await this.advanceCursor();
    if (this.isDone) return undefined;
    const documentId = this.current!.id;
    this.firstTimeRetrieving = false;
    const res = await this.database.getDocument(documentId, this.collectionName);
    /* c8 ignore next unreachable */
    if (res === undefined) throw new Error('Retrieved document undefined, but `next()` call did not return undefined');
    return res;
  }
  /**
   * Advance the Cursor
   * @returns true if has a next value, returns false if traversing has ended
   */
  public async advanceCursor(): Promise<[boolean, number | undefined]> {
    this.firstTimeRetrieving = false;
    let next = undefined;
    if (this.traversingOrder) {
      next = await this.btree.next(this.current, this.hint);
    } else {
      next = await this.btree.prev(this.current, this.hint);
    }
    if (next === undefined) {
      this.isDone = true;
      return [false, this.hint];
    } else if (this.end !== undefined) {
      this.current = next[0];
      this.hint = next[2];
      if (this.traversingOrder && this.compareKeys(this.end, this.current) <= 0) {
        this.isDone = true;
        return [false, this.hint];
      } else if (!this.traversingOrder && this.compareKeys(this.end, this.current) >= 0) {
        this.isDone = true;
        return [false, this.hint];
      } else {
        return [true, this.hint];
      }
    } else {
      this.current = next[0];
      this.hint = next[2];
      return [true, this.hint];
    }
  }
  /**
   * Check if Cursor is done traversing the whole Collection
   * @returns true if the Cursor is done traversing, false if not
   */
  public isDoneTraversing(): boolean {
    return this.isDone;
  }

  private compareKeys(key1: FieldBTreeKey, key2: FieldBTreeKey): number {
    /* c8 ignore next 4 */
    const compareValues = (v1: Value, v2: Value): number => {
      if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
      else if (typeof v1 === 'number') return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : v1 - v2;
      else return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
    };

    const valueComparison = compareValues(key1.value, key2.value);
    return valueComparison !== 0 ? valueComparison : compareValues(key1.id, key2.id);
  }
}
