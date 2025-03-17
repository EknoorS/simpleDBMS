// @author: Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date: 2025-2-18

import { BLOCK_SIZE, PageTableFile, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';
import { BTree } from './btree.mjs';
import { StringVAConfig, DocumentBTreeConfig, FieldBTreeConfig, StringDoubleVALBLConfig } from './btreeconfigs.mjs';
import { type ByteString } from './bytestring.mjs';
import { type File } from './file.mjs';
import { embed1, EMBEDDING_DIM, makeRawDBChunk, type Embedding } from './ollama-api.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';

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
export type Document = Map<string, Value>;
/**
 * Type for Documents with Metadata like embedding addresses
 */
export type DocumentWithMetadata = {
  document: Document;
  embeddingAddress?: [ea: VirtualAddress, ba: VirtualAddress];
};
/**
 * Type for concatenated VA
 */
export type DoubleVirtualAddressLBL = {
  virtualAddress1: VirtualAddress;
  virtualAddress2: VirtualAddress;
  linkedBucketListBytes: ByteString;
};

export type VirtualAddressAndLength = { virtualAddress: VirtualAddress; length: number; maxLength: number };

export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_NAME = 30;
export const MAXIMUM_LENGTH_FIELD_VALUE = (BLOCK_SIZE - 13) / 8 - 4;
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
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    const documentBTreeRoot = await this.file.alloc();
    const indexBTreeRoot = await this.file.alloc();
    const embeddingsBucketList = LinkedBucketList.create(this.file, undefined, EMBEDDING_DIM * 4, 7);
    const collectionAddresses = {
      virtualAddress1: documentBTreeRoot,
      virtualAddress2: indexBTreeRoot,
      linkedBucketListBytes: embeddingsBucketList.toBytes(),
    };
    // TODO: allocate embedding btree, and pointer to HSNW graph
    await collectionsBTree.insert(collectionName, collectionAddresses);
  }
  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(collectionName: string): Promise<void> {
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    let collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    const documentBTreeRoot = collectionAddresses.virtualAddress1;
    const indexBTreeRoot = collectionAddresses.virtualAddress2;
    let embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses.linkedBucketListBytes,
    );
    const documentBTree = new BTree<Value, VirtualAddressAndLength>(
      new DocumentBTreeConfig(),
      this.file,
      documentBTreeRoot,
    );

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
    collectionAddresses = await collectionsBTree.get(collectionName);
    await collectionsBTree.remove(collectionName);
    embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses!.linkedBucketListBytes,
    );
    await embeddingsBucketList.clear();
  }
  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  public async renameCollection(oldCollectionName: string, newCollectionName: string): Promise<void> {
    // check wether new name is already in use
    if ((await this.getCollectionNames()).has(newCollectionName))
      throw Error('The new name collection name is already occupied!');
    this.validateCollectionName(newCollectionName);
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(oldCollectionName);
    if (!collectionAddresses) {
      throw new Error('Collection with this old name does not exist.');
    }
    await collectionsBTree.insert(newCollectionName, collectionAddresses);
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
    if (!document.has('id')) {
      throw new Error('Document must contain an "id" field.');
    }
    let keys = document.keys();
    for (const key of keys) {
      this.validateFieldNameAndValue(key, document.get(key)!);
    }

    const idValue = document.get('id')!;
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentBTree = new BTree<Value, VirtualAddressAndLength>(
      new DocumentBTreeConfig(),
      this.file,
      documentBTreeRoot,
    );
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    // Check if document id is unique
    if ((await documentBTree.get(idValue)) !== undefined) {
      throw new Error(
        `A document with the ID "${idValue}" already exists in the collection "${collectionName}", ID should be unique.`,
      );
    }
    // Store document and update document b-tree
    const documentWithMetadata: DocumentWithMetadata = { document: document };
    await this.addEmbedding(idValue, collectionName, documentWithMetadata);
    const serializedDocument = this.documentToJSON(documentWithMetadata);
    const toWrite = Buffer.from(serializedDocument) as ByteString;
    const maxLength = Math.ceil(toWrite.length / BLOCK_SIZE) * BLOCK_SIZE;
    const documentBlockAddress = await this.file.alloc(maxLength);
    await this.file.write(documentBlockAddress, toWrite);

    await documentBTree.insert(idValue, {
      virtualAddress: documentBlockAddress,
      length: toWrite.length,
      maxLength: maxLength,
    });
    // Handle traversable fields
    keys = document.keys();
    for (const key of keys) {
      if (!this.isFieldNonTraversable(key)) {
        let fieldBTreeAddress = await indexBTree.get(key);
        // Check if field already exists
        if (fieldBTreeAddress === undefined) {
          fieldBTreeAddress = await this.file.alloc();
          await indexBTree.insert(key, fieldBTreeAddress);
        }
        const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, fieldBTreeAddress);
        // Add field value and document pointer to Field BTree
        const fieldKey: FieldBTreeKey = { value: document.get(key)!, id: idValue };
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
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    const documentBTree = new BTree<Value, VirtualAddressAndLength>(
      new DocumentBTreeConfig(),
      this.file,
      documentBTreeRoot,
    );
    const documentAddressInFile = await documentBTree.get(documentId);
    if (documentAddressInFile === undefined) {
      throw new Error(`Document with ID "${documentId}" does not exist in collection "${collectionName}".`);
    }
    const documentWithMetadata = await this.deleteDocumentFromAddress(
      documentBTree,
      documentId,
      collectionName,
      documentAddressInFile,
    );
    const keys = documentWithMetadata.document.keys();
    for (const key of keys) {
      if (!this.isFieldNonTraversable(key)) {
        const fieldBTreeAddress = (await indexBTree.get(key)) as VirtualAddress;
        const fieldBTree = new BTree<FieldBTreeKey, void>(new FieldBTreeConfig(), this.file, fieldBTreeAddress);
        const fieldBTreeKey: FieldBTreeKey = { id: documentId, value: documentWithMetadata.document.get(key)! };
        await fieldBTree.remove(fieldBTreeKey);
        if (await fieldBTree.isEmpty()) {
          await fieldBTree.free();
          await this.file.free(fieldBTreeAddress);
          await indexBTree.remove(key);
        }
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
    this.validateFieldNameAndValue(field.name, field.value);
    if (field.name === 'id')
      throw new Error(`Name of Field that has to be added cannot be "id", all Documents already have this Field`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);

    // Load document
    const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
    const document = documentWithMetadata.document;
    if (document.has(field.name)) {
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" already has a Field with name "${field.name}" and value "${document.get(field.name)}"`,
      );
    }

    document.set(field.name, field.value);
    await this.updateEmbedding(documentId, collectionName, documentWithMetadata);
    const serializedDocument = this.documentToJSON(documentWithMetadata);
    const toWrite = Buffer.from(serializedDocument) as ByteString;
    let newAddress = documentAddressInFile.virtualAddress;
    if (toWrite.length !== documentAddressInFile.length) {
      let newMaxLength = documentAddressInFile.maxLength;
      if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
        newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE) * BLOCK_SIZE;
        // following line already removes in btree
        await this.deleteDocumentFromAddress(documentsBTree, documentId, collectionName, documentAddressInFile, false);
        newAddress = await this.file.alloc(newMaxLength);
      } else await documentsBTree.remove(documentId);
      await documentsBTree.insert(documentId, {
        virtualAddress: newAddress,
        length: toWrite.length,
        maxLength: newMaxLength,
      });
    }
    await this.file.write(newAddress, toWrite);

    // Find/Create Field BTree
    if (this.isFieldNonTraversable(field.name)) return;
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
    if (fieldName === 'id') throw new Error(`Field with name "id" cannot be deleted`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
    const document = documentWithMetadata.document;

    const valueFromDocument = document.get(fieldName);
    if (valueFromDocument !== undefined) {
      document.delete(fieldName);
      await this.updateEmbedding(documentId, collectionName, documentWithMetadata);
      const serializedDocument = this.documentToJSON(documentWithMetadata);
      const toWrite = Buffer.from(serializedDocument) as ByteString;
      let newAddress = documentAddressInFile.virtualAddress;
      if (toWrite.length !== documentAddressInFile.length) {
        let newMaxLength = documentAddressInFile.maxLength;
        if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
          newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE);
          // following line already removes in btree
          await this.deleteDocumentFromAddress(
            documentsBTree,
            documentId,
            collectionName,
            documentAddressInFile,
            false,
          );
          newAddress = await this.file.alloc(newMaxLength);
        } else await documentsBTree.remove(documentId);
        await documentsBTree.insert(documentId, {
          virtualAddress: newAddress,
          length: toWrite.length,
          maxLength: newMaxLength,
        });
      }
      await this.file.write(newAddress, toWrite);
    } else {
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    }

    if (this.isFieldNonTraversable(fieldName)) return;
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    /* c8 ignore next unreachable */
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: valueFromDocument, id: documentId });
    if (await fieldBTree.isEmpty()) {
      await fieldBTree.free();
      await this.file.free(fieldBTreeRoot);
      await indexBTree.remove(fieldName);
    }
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
    /* c8 ignore next unreachable */
  ): Promise<void> {
    this.validateFieldNameAndValue(fieldName, newValue);
    if (fieldName === 'id') throw new Error(`Value of Field with name "id" cannot be changed`);
    const [documentBTreeRoot, indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = await documentsBTree.get(documentId);
    if (documentAddressInFile === undefined)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
    const document = documentWithMetadata.document;

    const valueFromDocument = document.get(fieldName);
    if (valueFromDocument !== undefined) {
      document.set(fieldName, newValue);
      await this.updateEmbedding(documentId, collectionName, documentWithMetadata);
      const serializedDocument = this.documentToJSON(documentWithMetadata);
      const toWrite = Buffer.from(serializedDocument) as ByteString;
      let newAddress = documentAddressInFile.virtualAddress;
      if (toWrite.length !== documentAddressInFile.length) {
        let newMaxLength = documentAddressInFile.maxLength;
        if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
          newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE);
          // following line already removes in btree
          await this.deleteDocumentFromAddress(
            documentsBTree,
            documentId,
            collectionName,
            documentAddressInFile,
            false,
          );
          newAddress = await this.file.alloc(newMaxLength);
        } else await documentsBTree.remove(documentId);
        await documentsBTree.insert(documentId, {
          virtualAddress: newAddress,
          length: toWrite.length,
          maxLength: newMaxLength,
        });
      }
      await this.file.write(newAddress, toWrite);
    } else {
      throw new Error(
        `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${fieldName}"`,
      );
    }

    if (this.isFieldNonTraversable(fieldName)) return;
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = await indexBTree.get(fieldName);
    /* c8 ignore next unreachable */
    if (fieldBTreeRoot === undefined) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    await fieldBTree.remove({ value: valueFromDocument, id: documentId });
    await fieldBTree.insert({ value: newValue, id: documentId });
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
    if (this.isFieldNonTraversable(oldFieldName)) throw new Error(`Given Field is a non-traversable Field`);
    if (oldFieldName === 'id') throw new Error(`Field "id" cannot be renamed`);
    if (newFieldName === 'id') throw new Error(`Field cannot be renamed to "id"`);
    this.validateFieldNameAndValue(newFieldName, 1); // validate just the name early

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
      const documentWithMetadata: DocumentWithMetadata = await this.addressToDocument(documentAddressInFile);
      const document = documentWithMetadata.document;

      const valueFromDocument = document.get(oldFieldName);
      if (valueFromDocument !== undefined) {
        document.delete(oldFieldName);
        document.set(newFieldName, valueFromDocument);
        await this.updateEmbedding(documentId, collectionName, documentWithMetadata);
        const serializedDocument = this.documentToJSON(documentWithMetadata);
        const toWrite = Buffer.from(serializedDocument) as ByteString;
        let newAddress = documentAddressInFile.virtualAddress;
        if (toWrite.length !== documentAddressInFile.length) {
          let newMaxLength = documentAddressInFile.maxLength;
          if (Math.ceil(toWrite.length / BLOCK_SIZE) !== documentAddressInFile.maxLength / BLOCK_SIZE) {
            newMaxLength = Math.ceil(toWrite.length / BLOCK_SIZE);
            // following line already removes in btree
            await this.deleteDocumentFromAddress(
              documentsBTree,
              documentId,
              collectionName,
              documentAddressInFile,
              false,
            );
            newAddress = await this.file.alloc(newMaxLength);
          } else await documentsBTree.remove(documentId);
          await documentsBTree.insert(documentId, {
            virtualAddress: newAddress,
            length: toWrite.length,
            maxLength: newMaxLength,
          });
        }
        await this.file.write(newAddress, toWrite);
      } /* c8 ignore next 4 unreachable*/ else {
        throw new Error(
          `Document with id "${documentId}" in Collection with name "${collectionName}" doesn't have a Field with name "${oldFieldName}"`,
        );
      }
    }
  }
  /* c8 ignore next */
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
    /* c8 ignore next unreachable */
    traversingOrder?: boolean,
    hint?: number,
  ): Promise<Cursor> {
    if (this.isFieldNonTraversable(fieldName)) throw new Error(`Cursor objects can only be made of traversable Fields`);

    // Find zero block of the Collection with given name
    const [_, indexBTreeAddress] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeAddress);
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
  public async getDatabase(): Promise<Map<string, Set<Document>>> {
    const result = new Map<string, Set<Document>>();
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      const collectionName = collectionKeyValue[0];
      const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, collectionKeyValue[1].virtualAddress1);
      const documents = new Set<Document>();
      let documentKeyValue = await documentBTree.next();
      while (documentKeyValue !== undefined) {
        documents.add((await this.addressToDocument(documentKeyValue[1])).document);
        const hint = documentKeyValue[2];
        documentKeyValue = await documentBTree.next(documentKeyValue[0], hint);
      }
      result.set(collectionName, documents);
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
    const documentBTree = await this.getDocumentBTree(collectionName);
    if (documentBTree === undefined) {
      return undefined;
    }
    const documents = [];
    let documentKeyValue = await documentBTree.next();
    while (documentKeyValue !== undefined) {
      documents.push((await this.addressToDocument(documentKeyValue[1])).document);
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
    const documentBTree = await this.getDocumentBTree(collectionName);
    if (documentBTree === undefined) {
      throw new Error("Collection with given name doesn't exist");
    }
    const documentKeyValue = await documentBTree.get(documentId);
    if (documentKeyValue === undefined) {
      return undefined;
    }
    const document = await this.addressToDocument(documentKeyValue);
    return document.document;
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
    const doc = await this.getDocument(documentId, collectionName);
    /* c8 ignore next unreachable */
    if (doc === undefined) throw new Error("Document with given name doesn't exist");
    const value = doc.get(fieldName);
    if (value !== undefined) return { name: fieldName, value: value } as Field;
    return undefined;
  }
  /**
   * Get a value of a given field of a given document
   * @param document document
   * @param fieldName field with this name has to exist
   * @returns a Field
   */
  public static getFieldOfDocument(document: Document, fieldName: string): Field {
    const value = document.get(fieldName);
    if (value !== undefined) return { name: fieldName, value: value } as Field;
    throw new Error(`Field with name "${fieldName}" doesn't exist`);
  }
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(): Promise<Set<string>> {
    const result = new Set<string>();
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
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
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    result += `Collection BTree\n`;
    result += await collectionsBTree.visualize();
    let collectionKeyValue = await collectionsBTree.next();
    while (collectionKeyValue !== undefined) {
      const collectionName = collectionKeyValue[0];

      const indexBTreeRoot = collectionKeyValue[1].virtualAddress2;
      const indexBTree = new BTree(new StringVAConfig(), this.file, indexBTreeRoot);
      result += `Index BTree of Collection "${collectionName}"\n`;
      result += await indexBTree.visualize();
      const documentBTreeRoot = collectionKeyValue[1].virtualAddress1;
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
    await this.deleteBTree(fieldBTree);
    await this.file.free(root);
  }
  /**
   * Delete an index BTree containing all traversable Fields of the Collection
   * @param root of IndexBTree that has to be deleted
   */
  private async deleteIndexBTree(root: VirtualAddress) {
    const indexBTree = new BTree<string, VirtualAddress>(new StringVAConfig(), this.file, root);
    await this.deleteBTree(indexBTree);
    await this.file.free(root);
  }
  /**
   * Deletes all entries from BTree and frees it, note that the location block is not freed
   * @param BTree The BTree to delete
   */
  private async deleteBTree<Key, Value>(BTree: BTree<Key, Value>) {
    let retrievedFromBTree = await BTree.next();
    while (retrievedFromBTree !== undefined) {
      const currentToRemove = retrievedFromBTree[0];
      await BTree.remove(currentToRemove);
      const hint = retrievedFromBTree[2];
      retrievedFromBTree = await BTree.next(currentToRemove, hint);
    }
    if (!(await BTree.isEmpty())) throw new Error("This shouldn't be possible");
    await BTree.free();
  }
  /**
   * @param collectionName name of the Collection whereof Document BTree & index BTree root have to be returned
   * @returns [root of BTree of Documents, root of index BTree of all traversable Fields of the Collection]
   */
  private async getDocumentBTreeRootAndIndexBTreeRoot(collectionName: string) {
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined)
      /* c8 ignore next */
      throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    return [collectionAddresses.virtualAddress1, collectionAddresses.virtualAddress2];
  }
  /**
   *
   * @param collectionName name of collection
   * @returns BTree of collection with given name or undefined if it doesn't exist
   */
  private async getDocumentBTree(collectionName: string): Promise<BTree<Value, VirtualAddressAndLength> | undefined> {
    const collectionsBTree = new BTree(new StringDoubleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) {
      return undefined;
    }
    const documentsBTreeAddress = collectionAddresses.virtualAddress1;

    const documentBTree = new BTree(new DocumentBTreeConfig(), this.file, documentsBTreeAddress);
    return documentBTree;
  }
  /* Private methods - Document helper functions */
  private documentToJSON(document: DocumentWithMetadata): string {
    const json = {
      document: [...document.document],
      embeddingAddress: document.embeddingAddress,
    };
    return JSON.stringify(json);
  }
  /**
   *
   * @param documentAddress Address of the document, has to be block aligned with current implementation
   */
  private async addressToDocument(serializedDocument: VirtualAddressAndLength): Promise<DocumentWithMetadata> {
    if (serializedDocument.length <= 0)
      throw new Error('Invalid document format: Length cannot be less than or equal to zero');

    const buffer = await this.file.read(serializedDocument.virtualAddress, serializedDocument.length);

    const sector = buffer.toString(undefined, 0, serializedDocument.length);
    const json = JSON.parse(sector) as Omit<DocumentWithMetadata, 'document'> & { document: [string, Value][] };
    const document = new Map<string, Value>(json.document) as Document;
    const result = {
      document: document,
      embeddingAddress: json.embeddingAddress,
    };
    return result;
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
    documentBTree: BTree<Value, VirtualAddressAndLength>,
    documentId: Value,
    collectionName: string,
    serializedDocument: VirtualAddressAndLength,
    removeEmbedding = true,
  ): Promise<DocumentWithMetadata> {
    // Load document
    const document = await this.addressToDocument(serializedDocument);
    if (removeEmbedding) await this.removeEmbedding(documentId, collectionName, document);
    await this.file.free(serializedDocument.virtualAddress, serializedDocument.maxLength);
    await documentBTree.remove(documentId);
    return document;
  }
  /* Private methods - Validate input */
  private validateCollectionName(name: string): void {
    if (name.length === 0) throw new Error(`Invalid collection name. Must be non-empty. Received ""`);
    if (name.length > MAXIMUM_LENGTH_COLLECTION_NAME)
      throw new Error(
        `Invalid collection name. Must be less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters. Received "${name}"`,
      );
  }
  private validateFieldNameAndValue(name: string, value: Value): void {
    if (name.length === 0) throw new Error(`Invalid field name. Must be non-empty. Received ""`);
    if (name.length > MAXIMUM_LENGTH_FIELD_NAME)
      throw new Error(
        `Invalid collection name. Must be less than ${MAXIMUM_LENGTH_FIELD_NAME} characters. Received "${name}"`,
      );

    if (typeof value === 'string') {
      if (!this.isFieldNonTraversable(name) && value.length > MAXIMUM_LENGTH_FIELD_VALUE)
        throw new Error(
          `Traversable field value too large (${value.length} > ${MAXIMUM_LENGTH_FIELD_VALUE}). Consider making the field non-traversible. Received "${value}"`,
        );
      if (value.length === 0) throw new Error(`Field value empty. Received ""`);
    }
  }
  private isFieldNonTraversable(name: string): boolean {
    return name.startsWith('_');
  }

  // -----------------------------------------------------------------------------------------------------------------------
  // Vector Database
  // -----------------------------------------------------------------------------------------------------------------------

  private isCollectionSearchable(name: string): boolean {
    return !name.startsWith('_');
  }
  /**
   * Adds embedding of document to the Vector Database, if document is too large adds multiple embeddings,
   * if embedding already exists it returns an error
   *
   * @param documentId Id of document to add embedding for
   * @param collectionName Collection of document to add embedding for
   * @param document document to add embedding to (it will get mutated)
   */
  public async addEmbedding(
    documentId: Value,
    collectionName: string,
    document: DocumentWithMetadata,
  ): Promise<DocumentWithMetadata> {
    if (!this.isCollectionSearchable(collectionName)) return document;
    if (document.embeddingAddress) throw new Error(`Document ${collectionName}/${documentId} already embedded`);
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    const embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses.linkedBucketListBytes,
    );

    const embedding = makeRawDBChunk(await embed1(JSON.stringify([...document.document])));
    const address = await embeddingsBucketList.insert(embedding);
    document.embeddingAddress = address;

    collectionAddresses.linkedBucketListBytes = embeddingsBucketList.toBytes();
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);
    return document;
  }

  /**
   * Changes embedding of document, if document is too large adds multiple embeddings
   *
   * @param documentId Id of document to add embedding for
   * @param collectionName Collection of document to add embedding for
   */
  public async updateEmbedding(
    documentId: Value,
    collectionName: string,
    document: DocumentWithMetadata,
  ): Promise<DocumentWithMetadata> {
    if (!this.isCollectionSearchable(collectionName)) return document;
    if (document.embeddingAddress === undefined)
      throw new Error(`Document ${collectionName}/${documentId} not embedded`);
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    const embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses.linkedBucketListBytes,
    );

    await embeddingsBucketList.remove(document.embeddingAddress);

    const embedding = makeRawDBChunk(await embed1(JSON.stringify([...document.document])));
    const address = await embeddingsBucketList.insert(embedding);
    document.embeddingAddress = address;

    collectionAddresses.linkedBucketListBytes = embeddingsBucketList.toBytes();
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);
    return document;
  }

  /**
   * Removes embedding of document from the Vector Database, if document is too large - multiple embeddings
   *
   * @param documentId Id of document to add embedding for
   * @param collectionName Collection of document to add embedding for
   * @param embedding The embedding
   */
  public async removeEmbedding(
    documentId: Value,
    collectionName: string,
    document: DocumentWithMetadata,
  ): Promise<void> {
    if (!this.isCollectionSearchable(collectionName)) return;
    if (document.embeddingAddress === undefined)
      throw new Error(`Document ${collectionName}/${documentId} not embedded`);
    const collectionsBTree = new BTree<string, DoubleVirtualAddressLBL>(new StringDoubleVALBLConfig(), this.file, 0);
    const collectionAddresses = await collectionsBTree.get(collectionName);
    if (collectionAddresses === undefined) throw new Error(`Collection with name "${collectionName}" doesn't exist`);
    const embeddingsBucketList = await LinkedBucketList.fromBytes(
      this.file,
      undefined,
      collectionAddresses.linkedBucketListBytes,
    );

    await embeddingsBucketList.remove(document.embeddingAddress);

    collectionAddresses.linkedBucketListBytes = embeddingsBucketList.toBytes();
    await collectionsBTree.remove(collectionName);
    await collectionsBTree.insert(collectionName, collectionAddresses);
  }

  /**
   * Returns an embedding or undefined if the document doesn't have an embedding
   *
   * @param documentId Id of document to get embedding for
   * @param collectionName Collection of document
   */
  public async getEmbedding(document: DocumentWithMetadata): Promise<Embedding | undefined> {
    if (document.embeddingAddress === undefined) return undefined;
    return (await this.file.read(document.embeddingAddress[0], EMBEDDING_DIM * 4)) as Embedding;
  }

  /**
   * @param embedding1 First embedding
   * @param embedding2 Second embedding
   * @returns Cosine similarity
   */
  public calculateCosineSimilarity(embedding1: Embedding, embedding2: Embedding): number {
    let cosine = 0;
    for (let i = 0; i < EMBEDDING_DIM; i++) {
      cosine += embedding1.readFloatLE(i * 4) * embedding2.readFloatLE(i * 4);
    }
    return cosine;
  }

  // TODO linear search for now
  public async search(collectionName: string, query: string): Promise<Document[]> {
    const [documentBTreeRoot, _indexBTreeRoot] = await this.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const queryEmb = makeRawDBChunk(await embed1(query));
    let res = await documentsBTree.next();
    const matches: [number, Document][] = [];
    while (res !== undefined) {
      const document = await this.addressToDocument(res[1]);
      const emb = await this.getEmbedding(document);
      if (emb !== undefined) {
        const score = this.calculateCosineSimilarity(emb, queryEmb);
        matches.push([score, document.document]);
      }
      res = await documentsBTree.next(res[0], res[2]);
    }
    matches.sort((a, b) => b[0] - a[0]);
    return matches.slice(0, Math.min(5, matches.length)).map((a) => a[1]);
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
