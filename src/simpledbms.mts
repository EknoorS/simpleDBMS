// @author: Ward Van Nuffelen, Ilias Deschuyter, Rik Robben
// @date: 2024-11-24

import { BLOCK_SIZE, InMemoryBlockFileMock, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';
import { BTree, MockBTree } from './btree.mjs';
import { CollectionBTreeConfig, DocumentBTreeConfig, FieldBTreeConfig, IndexBTreeConfig } from './btreeconfigs.mjs';
import { MockFile } from './file.mjs';
import { bytesToPointer, pointerToBytes } from './utils.mjs';
import { type ByteString } from './bytestring.mjs';
import { type File } from './file.mjs';

//From assignment, we have to be able to:
// - Create or open database file <- Functions from file
// - Insert documents into collection <- Update zero block, add collection zero block and create b-trees for all traversable fields
// - Update and delete documents <- Update b-trees correctly
// - Traverse collections:
// >> Creating a cursor to traverse in order of a given traversable field <- Class constructor, every instance specific to one collection and one traversable field in that collection
// >> Retrieving document cursor points at <- Return id value to inspect
// >> Moving the cursor to the next document <- Iterate over keys of b-tree leaf nodes
//Inspect documents <- Find all field values associated with document id?

/**
 * Type for values of Field objects
 */
export type Value = string | boolean | number;
/**
 * Interface for key of Field BTrees
 */
export interface FieldBTreeKey {
  value: Value;
  id: Value;
}
/**
 * Interface for value of Index BTrees
 */
export interface IndexBTreeValue {
  pointer: VirtualAddress;
  type: Value;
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
export const MAXIMUM_LENGTH_COLLECTION_NAME = 50;
export const MAXIMUM_LENGTH_FIELD_KEY = 20;
export const MAXIMUM_LENGTH_FIELD_VALUE = 100;
export const MAXIMUM_LENGTH_SERIALIZED_DOCUMENT = BLOCK_SIZE; // Documents currently constraint to 1 block
// This value isn't correct, but the constant is used in functions. It should be corrected.
const VIRTUAL_ADDRESS_LENGTH = 8;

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
    const blockFile = await InMemoryBlockFileMock.open(file);
    return new Database(blockFile);
  }

  // basic functions (to be made async)
  // basic functions
  /**
   * Create empty collections in the database
   *
   * @param collectionName Name of the to be created empty collection
   */
  public async createEmptyCollection(collectionName: string): Promise<void> {
    // Validate collection name
    if (!collectionName || collectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME) {
      throw new Error(
        `Invalid collection name. Must be non-empty and less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters.`,
      );
    }
    // Read root pointer of the collections BTree from the zero block
    const zeroBlock = await this.file.read(0, VIRTUAL_ADDRESS_LENGTH);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    // Load BTree of collections
    const collectionsBTree = new BTree<string, VirtualAddress>(
      new CollectionBTreeConfig(),
      this.file,
      collectionsBTreeAddress,
    ); // ERROR because File still has to change to BlockFile in BTree.mts
    // Check if collection with same name already exists
    if (collectionsBTree.get(collectionName) !== undefined) {
      throw new Error('Collection with this name already exists.');
    }
    // Create a new zero block for the collection
    const collectionZeroBlockAddress = await this.file.alloc();
    collectionsBTree.insert(collectionName, collectionZeroBlockAddress);

    // /!\ The following has been inspired by the create function, very much not certain about this:

    // Create documents b-tree for this collection
    const documentsBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file); // ERROR because File still has to change to BlockFile in BTree.mts
    // Create index b-tree for this collection
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file); // ERROR because File still has to change to BlockFile in BTree.mts

    // Layout in collectionZeroBlockAddress is:
    // documentBTreeRoot (VIRTUAL_ADDRESS_LENGTH bytes), indexBTreeRoot(VIRTUAL_ADDRESS_LENGTH bytes)

    const documentBTreeRoot = pointerToBytes(documentsBTree.getRoot()!);
    await this.file.write(collectionZeroBlockAddress, documentBTreeRoot);

    const indexBTreeRoot = pointerToBytes(indexBTree.getRoot()!);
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
    // Validate id field exists
    const idField = Array.from(document).find((field) => field.name === 'id');
    if (!idField) {
      throw new Error('Document must contain an "id" field.');
    }
    // Locate collection
    const zeroBlock = await this.file.read(0, VIRTUAL_ADDRESS_LENGTH);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree<string, VirtualAddress>(
      new CollectionBTreeConfig(),
      this.file,
      collectionsBTreeAddress,
    ); // ERROR because File still has to change to BlockFile in BTree.mts
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) {
      throw new Error(`Collection "${collectionName}" does not exist.`);
    }
    // Access collection's data
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, 2 * VIRTUAL_ADDRESS_LENGTH);
    const documentBTreeRoot = collectionZeroBlockData.readUIntLE(0, VIRTUAL_ADDRESS_LENGTH);
    const indexBTreeRoot = collectionZeroBlockData.readUIntLE(VIRTUAL_ADDRESS_LENGTH, 2 * VIRTUAL_ADDRESS_LENGTH);
    const documentBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file, documentBTreeRoot); // ERROR because File still has to change to BlockFile in BTree.mts
    const indexBTree = new BTree<string, IndexBTreeValue>(new IndexBTreeConfig(), this.file, indexBTreeRoot); // ERROR because File still has to change to BlockFile in BTree.mts
    // Check if document id is unique
    const docId = idField.value;
    if (documentBTree.get(docId)) {
      throw new Error(`A document with the ID "${docId}" already exists in the collection "${collectionName}".`);
    }
    // Store document and update document b-tree
    const documentBlockAddress = await this.file.alloc();
    const serializedDocument = JSON.stringify(Array.from(document));
    if (serializedDocument.length > MAXIMUM_LENGTH_SERIALIZED_DOCUMENT) {
      throw new Error('Document exceeds maximum allowed size.');
    }
    await this.file.write(documentBlockAddress, Buffer.from(serializedDocument) as ByteString);
    documentBTree.insert(docId, documentBlockAddress);
    // Handle traversable fields
    for (const field of document) {
      if (!field.name.startsWith('_')) {
        const fieldBTreeAddress = indexBTree.get(field.name);
        let fieldBTree: BTree<FieldBTreeKey, VirtualAddress>;
        // Check if field already exists
        if (!fieldBTreeAddress) {
          fieldBTree = new BTree<FieldBTreeKey, VirtualAddress>(new FieldBTreeConfig(), this.file); // ERROR because File still has to change to BlockFile in BTree.mts
          const indexBTreeValue: IndexBTreeValue = {
            pointer: fieldBTree.getRoot()!,
            type: typeof field.value,
          };
          indexBTree.insert(field.name, indexBTreeValue);
        } else {
          // Check if value of field matches
          if (typeof field.value !== fieldBTreeAddress.type) {
            throw new Error('Field value has the wrong type!');
          }
          fieldBTree = new BTree<FieldBTreeKey, VirtualAddress>(new FieldBTreeConfig(), this.file, fieldBTreeAddress); // ERROR because File still has to change to BlockFile in BTree.mts
        }
        // Add field value and document pointer to Field BTree
        const fieldKey: FieldBTreeKey = { value: field.value, id: docId };
        const fieldValue: VirtualAddress = documentBlockAddress;
        fieldBTree.insert(fieldKey, fieldValue);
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
    // Locate collection
    const zeroBlock = await this.file.read(0, VIRTUAL_ADDRESS_LENGTH);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree<string, VirtualAddress>(
      new CollectionBTreeConfig(),
      this.file,
      collectionsBTreeAddress,
    ); // ERROR because File still has to change to BlockFile in BTree.mts
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) {
      throw new Error(`Collection "${collectionName}" does not exist.`);
    }
    // Locate document in DocumentBTree
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, 2 * VIRTUAL_ADDRESS_LENGTH);
    const documentBTreeRoot = collectionZeroBlockData.readUIntLE(0, VIRTUAL_ADDRESS_LENGTH);
    const indexBTreeRoot = collectionZeroBlockData.readUIntLE(VIRTUAL_ADDRESS_LENGTH, 2 * VIRTUAL_ADDRESS_LENGTH);
    const documentBTree = new BTree<Value, VirtualAddress>(new DocumentBTreeConfig(), this.file, documentBTreeRoot); // ERROR because File still has to change to BlockFile in BTree.mts
    const documentBlockAddress = documentBTree.get(documentId);
    if (!documentBlockAddress) {
      throw new Error(`Document with ID "${documentId}" does not exist in collection "${collectionName}".`);
    }
    // Load document
    const serializedDocument = await this.file.read(documentBlockAddress);
    const document: Document = new Set(JSON.parse(serializedDocument.toString()) as Field[]);
    // Remove references in Field BTrees
    const indexBTree = new BTree<string, IndexBTreeValue>(new IndexBTreeConfig(), this.file, indexBTreeRoot); // ERROR because File still has to change to BlockFile in BTree.mts
    let idValue: Value;
    for (const field of document) {
      if (field.name === 'id') {
        idValue = field.value;
        break;
      }
    }
    for (const field of document) {
      if (!field.name.startsWith('_')) {
        const fieldBTreeData = indexBTree.get(field.name) as IndexBTreeValue;
        const fieldBTree = new BTree<FieldBTreeKey, VirtualAddress>(
          new FieldBTreeConfig(),
          this.file,
          fieldBTreeData.pointer,
        ); // ERROR because File still has to change to BlockFile in BTree.mts
        const key: FieldBTreeKey = {
          id: idValue!,
          value: field.value,
        };
        fieldBTree.remove(key);

        // /!\ Optionally, free Field BTree if empty
      }
    }
    // Remove document from document tree
    documentBTree.remove(documentId);
    // Free document block
    await this.file.free(documentBlockAddress);
    return;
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
    _collectionName: string,
    _fieldName: string,
    startValue: Value,
    traversingOrder: boolean,
  ): Promise<Cursor> {
    /** TO DO:
     * find btree of given traversable field (error? if doesnt exist)
     * give btree + starting value + order of traversal + database object to Cursor constructor
     */
    const address = await this.file.alloc();
    const btreeExample = new BTree(
      new (class implements BTreeConfig<string, string> {
        compareKeys(key1: string, key2: string): number {
          return key1.localeCompare(key2);
        }

        keyToBytes(key: string): ByteString {
          return Buffer.from(key) as ByteString;
        }

        valueToBytes(value: string): ByteString {
          return Buffer.from(value) as ByteString;
        }

        bytesToKey(startBuffer: ByteString): [string, number] {
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }

        bytesToValue(startBuffer: ByteString): [string, number] {
          const nullByteIndex = startBuffer.indexOf(0);
          return [startBuffer.subarray(0, nullByteIndex).toString(), nullByteIndex + 1];
        }
      })(),
      this.file,
      address,
    );
    return Promise.resolve(new Cursor(btreeExample, startValue.toString(), traversingOrder, this));
  }
  /**
   * Commit the changes made
   */
  public async commit(): Promise<void> {
    /** TO DO:
     * ???
     */
    return Promise.resolve();
  }

  // other functions
  /**
   * Delete a collection
   *
   * @param collectionName collection with this name has to exist
   */
  public async deleteCollection(collectionName: string): Promise<void> {
    // Read root pointer of the collections BTree from the zero block
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    // Load BTree of collections
    const collectionsBTree = new BTree<string, VirtualAddress>(
      new CollectionBTreeConfig(),
      this.file,
      collectionsBTreeAddress,
    ); // ERROR because File still has to change to BlockFile in BTree.mts
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    // Check if collection with name exists
    if (collectionZeroBlockAddress === undefined) {
      throw new Error("Collection with this name doesn't exist.");
    }
    // Get collection zero block data
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress);
    const documentBTreeRoot = collectionZeroBlockData.readUIntLE(0, VIRTUAL_ADDRESS_LENGTH);
    const indexBTreeRoot = collectionZeroBlockData.readUIntLE(VIRTUAL_ADDRESS_LENGTH, 2 * VIRTUAL_ADDRESS_LENGTH);
    // Free all space taken up by the collection

    // /!\ TO BE IMPLEMENTED: DELETE documentBTree AND all documents AND indexBTree

    await this.file.free(collectionZeroBlockAddress);
    collectionsBTree.remove(collectionName);
    return;
  }
  /**
   * Rename collection
   *
   * @param oldCollectionName the collection of which the name has to be changed
   * @param newCollectionName the new name of the collection
   */
  public async renameCollection(oldCollectionName: string, newCollectionName: string): Promise<void> {
    // Validate collection name
    if (!newCollectionName || newCollectionName.length > MAXIMUM_LENGTH_COLLECTION_NAME) {
      throw new Error(
        `Invalid new collection name. Must be non-empty and less than ${MAXIMUM_LENGTH_COLLECTION_NAME} characters.`,
      );
    }
    // Read root pointer of the collections BTree from the zero block
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    // Load BTree of collections
    const collectionsBTree = new BTree<string, VirtualAddress>(
      new CollectionBTreeConfig(),
      this.file,
      collectionsBTreeAddress,
    ); // ERROR because File still has to change to BlockFile in BTree.mts
    // Check if collection with same name already exists, if not change collection name
    if (collectionsBTree.get(newCollectionName) !== undefined) {
      throw new Error('Collection with this new name already exists.');
    }
    const collectionZeroBlockAddress = collectionsBTree.get(oldCollectionName);
    collectionsBTree.remove(oldCollectionName);
    collectionsBTree.insert(newCollectionName, collectionZeroBlockAddress!);
    return;
  }
  /**
   * Add a field to a given document in a given collection
   *
   * @param collectionName collection with this name has to exist
   * @param documentId document with this id has to exist
   * @param field field to add to the document with given id of the given collection
   */
  // low prio
  public async addField(collectionName: string, documentId: Value, field: Field): Promise<void> {
    // Find zero block of the Collection with given name
    if (field.name === 'id')
      throw new Error(`Name of Field that has to be added cannot be "id", all Documents already have this Field`);
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    // Find document with given id in BTree of all documents
    const documentBTreeRoot = collectionZeroBlockData.subarray(undefined, VIRTUAL_ADDRESS_LENGTH);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = documentsBTree.get(documentId);
    if (!documentAddressInFile)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    // TO DO: add field to document in file
    //throw new Error(`Given Field "${field.name}" already exists in Document with id "${id}", value: "${oldValue}"`)

    // Find/Create Field BTree
    if (field.name.startsWith('_')) return;
    // TO DO: cast this type to VirtualAddress + implement correct (read correctly from collectionZeroBlock)
    const indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    let fieldBTreeRoot = indexBTree.get(field.name);
    if (!fieldBTreeRoot) {
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
      fieldBTree.insert(field.name, field.value);
    } else {
      const fieldBTree = new BTree(new FieldBTreeConfig(), this.file);
      fieldBTreeRoot = fieldBTree.getRoot();
      if (!fieldBTreeRoot) throw new Error(`I don't understand why this value is undefined`);
      fieldBTree.insert(field.name, field.value);
      indexBTree.insert(field.name, fieldBTreeRoot);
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
  // low prio
  public async deleteField(collectionName: string, documentId: Value, fieldName: string): Promise<void> {
    // Find zero block of the Collection with given name
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    // Check if Field is traversable, if so: already do the BTree logic to check whether or not Field exists in the given Collection
    // TO DO: cast this type to VirtualAddress
    let indexBTreeRoot, fieldBTreeRoot;
    let indexBTree;
    if (!fieldName.startsWith('_')) {
      indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
      indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
      fieldBTreeRoot = indexBTree.get(fieldName);
      if (!fieldBTreeRoot) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    }

    // Find document with given id in BTree of all documents
    const documentBTreeRoot = collectionZeroBlockData.subarray(undefined, VIRTUAL_ADDRESS_LENGTH);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = documentsBTree.get(documentId);
    if (!documentAddressInFile)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    // TO DO: delete field from document in file & get value of the field (to use in fieldBTree later)
    //throw new Error(`Given Field "${field.name}" doesn't exist in Document with id "${id}", value: "${oldValue}"`)
    const fieldValue: Value = 0;

    // Delete Field from BTree of Field (if the Field is traversable)
    if (fieldName.startsWith('_')) return;
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    // TO DO: do all the remaining code correctly
    const idToBytes: ByteString = documentId as ByteString;
    const valueToBytes = fieldValue as ByteString;
    const fieldBTreeEntry: ByteString;
    fieldBTreeEntry.write(idToBytes);
    fieldBTreeEntry.write(valueToBytes);
    fieldBTree.remove(fieldBTreeEntry);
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
    if (fieldName === 'id')
      throw new Error(`Value of Field "id" cannot be changed (if later implemented, uniqueness has to be checked)`);
    // Find zero block of the Collection with given name
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    // Check if Field is traversable, if so: already do the BTree logic to check whether or not Field exists in the given Collection
    // TO DO: cast this type to VirtualAddress
    let indexBTreeRoot, fieldBTreeRoot;
    let indexBTree;
    if (!fieldName.startsWith('_')) {
      indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
      indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
      fieldBTreeRoot = indexBTree.get(fieldName);
      if (!fieldBTreeRoot) throw new Error(`Field with name "${fieldName}" doesn't exist in the Collection`);
    }

    // Find document with given id in BTree of all documents
    const documentBTreeRoot = collectionZeroBlockData.subarray(undefined, VIRTUAL_ADDRESS_LENGTH);
    const documentsBTree = new BTree(new DocumentBTreeConfig(), this.file, documentBTreeRoot);
    const documentAddressInFile = documentsBTree.get(documentId);
    if (!documentAddressInFile)
      throw new Error(`Document with id "${documentId}" in Collection with name "${collectionName}" doesn't exist.`);
    // TO DO: change field in document in file & get original value of the field (to use in fieldBTree later)
    const fieldValue: Value = 0;

    if (fieldName.startsWith('_')) return;
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    // TO DO: do all the remaining code in this if-block correctly
    const idToBytes: ByteString = documentId as ByteString;
    const valueToBytes = fieldValue as ByteString;
    const fieldBTreeEntry: ByteString;
    fieldBTreeEntry.write(valueToBytes);
    fieldBTreeEntry.write(idToBytes);
    fieldBTree.remove(fieldBTreeEntry);

    fieldBTreeEntry.write(newValue);
    fieldBTree.insert(fieldBTreeEntry, documentAddressInFile);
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
    if (oldFieldName === 'id')
      throw new Error(`Value of Field "id" cannot be changed (if later implemented, uniqueness has to be checked)`);
    if (oldFieldName === 'id') throw new Error(`Field "id" cannot be renamed`);

    // Find zero block of the Collection with given name
    const zeroBlock = await this.file.read(0, 8);
    const collectionsBTreeAddress = bytesToPointer(zeroBlock);
    const collectionsBTree = new BTree(new CollectionBTreeConfig(), this.file, collectionsBTreeAddress);
    const collectionZeroBlockAddress = collectionsBTree.get(collectionName);
    if (!collectionZeroBlockAddress) throw new Error(`Collection with name "${collectionName}" doesn't exist.`);
    const collectionZeroBlockData = await this.file.read(collectionZeroBlockAddress, VIRTUAL_ADDRESS_LENGTH * 2);

    // Find IndexBTree and change name of Field there.
    // TO DO: cast this type to VirtualAddress
    const indexBTreeRoot = collectionZeroBlockData.subarray(VIRTUAL_ADDRESS_LENGTH, VIRTUAL_ADDRESS_LENGTH * 2);
    const indexBTree = new BTree(new IndexBTreeConfig(), this.file, indexBTreeRoot);
    const fieldBTreeRoot = indexBTree.get(oldFieldName);
    if (!fieldBTreeRoot) throw new Error(`Field with name "${oldFieldName}" doesn't exist`);
    indexBTree.remove(oldFieldName);
    indexBTree.insert(newFieldName, fieldBTreeRoot);

    // Change name in all Documents
    const fieldBTree = new BTree(new FieldBTreeConfig(), this.file, fieldBTreeRoot);
    let dataFromBtree = fieldBTree.next()!;
    while (dataFromBtree) {
      const addressOfDocument = dataFromBtree[1];
      const currentKey = dataFromBtree[0];
      // TO DO: add code that changes name of field in document with given address
      const tmp = fieldBTree.next(currentKey);
      if (!tmp) break;
      dataFromBtree = tmp;
    }
    return;
  }
  /**
   * Get a representation of the whole DataBase
   *
   * @returns a set of collections
   */
  public async getDatabase(): Promise<Set<Collection>> {
    /** TO DO:
     * use implementation of `getCollection` for every collection in the collection btree
     */
    return Promise.resolve(new Set(this.mockCollections));
  }
  /**
   * Get all the names of all the collections in the DataBase, without their contents
   *
   * @returns a set of collection names
   */
  public async getCollectionNames(): Promise<Set<string>> {
    /** TO DO:
     * traverse collection btree
     * put all names in a set
     */
    const result = new Set<string>();
    for (const { name: n } of this.mockCollections) {
      result.add(n);
    }
    return Promise.resolve(result);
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
    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        const result: Collection = { name: c.name, documents: new Set(c.documents) };
        return Promise.resolve(result);
      }
    }
    throw new Error('Collection with given name not found');
  }
  private async _getCollection(collectionName: string): Promise<Collection> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    for (const c of this.mockCollections) {
      if (c.name === collectionName) {
        return Promise.resolve(c); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error('Collection with given name not found');
  }
  /**
   * Get a representation of a given document in a given collection
   *
   * @param documentId document with this id has to exist
   * @param collectionName collection with this name has to exist
   * @returns a document
   */
  public async getDocument(documentId: Value, collectionName: string): Promise<Document> {
    /** TO DO:
     * check if collection exists using collection btree (error? if doesnt)
     * go to collection zero block
     * check if document exists using document "id" btree (error? if doesnt)
     * go to document in file
     * return document (with right representation)
     */
    const collection = await this.getCollection(collectionName);
    for (const d of collection.documents) {
      for (const field of d) {
        if (field.name === 'id' && field.value === documentId) return Promise.resolve(new Set(d));
      }
    }
    throw new Error('Document with given Id not found in given Collection');
  }

  private async _getDocument(documentId: Value, collectionName: string): Promise<Document> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    const collection = await this._getCollection(collectionName);
    for (const d of collection.documents) {
      for (const field of d) {
        if (field.name === 'id' && field.value === documentId) return Promise.resolve(d); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error('Document with given Id not found in given Collection');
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
     */
    const doc = await this.getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        const result: Field = { name: field.name, value: field.value };
        return Promise.resolve(result);
      }
    }
    throw new Error("Field with given name doesn't exist");
  }
  private async _getField(collectionName: string, documentId: Value, fieldName: string): Promise<Field> {
    /** TO DO:
     * will (probably) be deleted with real implementation
     */
    const doc = await this._getDocument(documentId, collectionName);
    for (const field of doc) {
      if (field.name === fieldName) {
        return Promise.resolve(field); // /!\ REPRESENTATION EXPOSURE /!\ but only used where we actually need it to expose xp
      }
    }
    throw new Error("Field with given name doesn't exist");
  }
}

class Cursor {
  private btree: BTree<string, Value>;
  private current: string;
  private firstTimeRetrieving: boolean;
  private isDone: boolean;
  private traversingOrder: boolean; // true == next() ; false == prev()
  _database: Database; //make private once linter stops complaining
  /**
   * Creates an instance of the Cursor class
   *
   * @param btree the BTree object to traverse
   * @param startingValue value where traversing has to start
   * @param traversingOrder order in which to traverse ('true' is upwards of startingValue, 'false' is downwards of startingValue)
   * @param database the DB object for which the traversing has to be done
   */
  constructor(btree: BTree<string, Value>, startingValue: string, traversingOrder: boolean, database: Database) {
    this.btree = btree;
    this.current = startingValue;
    this.firstTimeRetrieving = true;
    this.isDone = false;
    this.traversingOrder = traversingOrder;
    this._database = database;
  }
  /**
   * @returns undefined is the Cursor is done traversing, otherwise returns the Document containing the value of the current node to where the Cursor points
   */
  public async retrieveDocument(): Promise<Document | undefined> {
    /** TO DO:
     * implement using methods from `Database` class
     */
    if (this.firstTimeRetrieving) await this.advanceCursor();
    if (this.isDone) return Promise.resolve(undefined);
    //const valueRetrievedFromBTree = this.btree.get(this.current);
    // gebruik "this.current" (en eventueel "valueRetrievedFromBTree", alhoewel ik denk dat je deze eigenlijk niet nodig hebt)
    // om het juiste document op te zoeken mbv de daarvoor bestaande btrees
    throw new Error('Not yet implemented');
  }
  /**
   * Advance the Cursor
   * @returns true if has a next value, returns false if traversing has ended
   */
  public async advanceCursor(): Promise<boolean> {
    let next;
    if (this.traversingOrder) next = await this.btree.next(this.current.toString());
    else next = await this.btree.prev(this.current.toString());
    if (next === undefined) {
      this.isDone = true;
      return Promise.resolve(false);
    } else {
      this.current = next[0];
      return Promise.resolve(true);
    }
  }
  /**
   * Inidicates whether or not the Cursor is done traversing or not
   */
  public async isDoneTraversing(): Promise<boolean> {
    return Promise.resolve(this.isDone);
  }
}
