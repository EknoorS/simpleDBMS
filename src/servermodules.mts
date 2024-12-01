// @author Mats Vanhamel
// @date 2024-11-25

import { type Document, type Collection, type Field, type Value } from './simpledbms.mjs';

/**
 * Dummy cursor class to use until final version is implemented, simply iterates over a given array of documents using the simpledbms.mts Cursor API
 */
export class DummyCursor {
  private mockbtree: Array<Document>;
  private traversingOrder: boolean; // true == next() ; false == prev()
  private index: number;
  /**
   * Creates an instance of the Cursor class
   *
   * @param btree the BTree object to traverse
   * @param startingValue value where traversing has to start
   * @param traversingOrder order in which to traverse ('true' is upwards of startingValue, 'false' is downwards of startingValue)
   * @param database the DB object for which the traversing has to be done
   */
  constructor(mockbtree: Array<Document>, traversingOrder: boolean) {
    this.mockbtree = mockbtree;
    this.traversingOrder = traversingOrder;
    this.index = traversingOrder ? 0 : mockbtree.length - 1;
  }
  /**
   * @returns undefined is the Cursor is done traversing, otherwise returns the Document containing the value of the current node to where the Cursor points
   */
  public async retrieveDocument(): Promise<Document | undefined> {
    return Promise.resolve(this.mockbtree.at(this.index));
  }
  /**
   * Advance the Cursor
   * @returns true if has a next value, returns false if traversing has ended
   */
  public async advanceCursor(): Promise<boolean> {
    if (this.traversingOrder) {
      this.index++;
    } else {
      this.index--;
    }

    return Promise.resolve(this.index >= 0 && this.index < this.mockbtree.length);
  }
  /**
   * Inidicates whether or not the Cursor is done traversing or not
   */
  public async isDoneTraversing(): Promise<boolean> {
    return Promise.resolve(this.index < 0 || this.index >= this.mockbtree.length);
  }

  public resetCursor(): void {
    this.index = this.traversingOrder ? 0 : this.mockbtree.length - 1;
  }
}

/**
 * Creates a new collection containing only the documents which have a certain field defined
 * @param collection The collection which is to be grouped
 * @param fieldName The field by which the collection is grouped
 * @returns The grouped collection as a new Collection object
 */
export function groupBy(collection: Collection, fieldName: string): Collection {
  const filteredCollection: Collection = {
    name: collection.name,
    documents: new Set<Document>(),
  };
  for (const document of collection.documents) {
    for (const field of document) {
      if (field.name === fieldName) {
        filteredCollection.documents.add(deepCloneDocument(document));
      }
    }
  }
  return filteredCollection;
}

/**
 * Projects collection onto new collection with only the desired fields
 * @param collection The original collection which will be projected
 * @param fieldNames The fields which are to be kept in the projection
 * @returns The projected collection as a new Collection object
 */
export function project(collection: Collection, fieldNames: Set<string>): Collection {
  const projectedCollection: Collection = deepCloneCollection(collection);
  for (const document of projectedCollection.documents) {
    for (const field of document) {
      if (!fieldNames.has(field.name)) {
        document.delete(field);
      }
    }
  }
  return projectedCollection;
}

/**
 * Unimplemented natural join
 */
export function naturalJoin(_collectionName1: string, _collectionName2: string): Collection {
  return {
    name: 'natural join dummy collection',
    documents: new Set<Document>([
      new Set<Field>([
        { name: 'natural', value: 'join' },
        { name: 'dummy', value: 'return' },
      ]),
    ]),
  };
}

/**
 * Unimplemented sort
 */
export function sort(_collectionName: string, _fieldName: string): Collection {
  return {
    name: 'sort dummy collection',
    documents: new Set<Document>([
      new Set<Field>([
        { name: 'sort', value: 'function' },
        { name: 'dummy', value: 'return' },
      ]),
    ]),
  };
}

/**
 * Unimplemented filter
 */
export function filter(_collectionName: string, _fieldName: string, _startValue: Value, _endValue: Value): Collection {
  return {
    name: 'filter dummy collection',
    documents: new Set<Document>([
      new Set<Field>([
        { name: 'filter', value: 'function' },
        { name: 'dummy', value: 'return' },
      ]),
    ]),
  };
}

/**
 * join collections when given cursor objects to these collections
 * EVENTUAL IMPLEMENTATION WILL NOT TAKE CURSORS AS INPUT, BUT RETRIEVE CURSORS FROM simpledbms.mts THROUGH COLLECTION NAMES
 */
export async function naturalJoinCursors(cursor1: DummyCursor, cursor2: DummyCursor): Promise<Collection> {
  const joinedCollection: Collection = { name: 'joinedCollection', documents: new Set<Document>() };

  while (!(await cursor1.isDoneTraversing())) {
    const item1: Document | undefined = await cursor1.retrieveDocument();
    let doc1: Document;
    if (item1 !== undefined) {
      doc1 = item1;
    } else {
      throw new Error('Retrieved unexpected undefined value from cursor');
    }
    cursor2.resetCursor(); // Only necessary for dummy cursor, eventually to be replaced by getting new cursor object
    while (!(await cursor2.isDoneTraversing())) {
      const item2: Document | undefined = await cursor2.retrieveDocument();
      let doc2: Document;
      if (item2 !== undefined) {
        doc2 = item2;
      } else {
        throw new Error('Retrieved unexpected undefined value from cursor');
      }
      const joinedDoc: Document = joinDocuments(doc1, doc2);
      if (joinedDoc.size > 0) {
        joinedCollection.documents.add(joinedDoc);
      }
      await cursor2.advanceCursor();
    }
    await cursor1.advanceCursor();
  }
  return joinedCollection;
}

export function joinDocuments(doc1: Document, doc2: Document): Document {
  const joinedDocument: Document = deepCloneDocument(doc1);
  for (const field2 of doc2) {
    let matchingFieldName: boolean = false;
    for (const field1 of doc1) {
      if (field1.name === field2.name) {
        matchingFieldName = true;
        if (field1.value !== field2.value) {
          return new Set<Field>(); // field values not matching => empty join
        }
        break;
      }
    }
    if (!matchingFieldName) {
      joinedDocument.add(cloneField(field2));
    }
  }
  return joinedDocument;
}

/**
 * Creates a deepclone of a Collection object
 */
export function deepCloneCollection(collection: Collection): Collection {
  const cloneCollection: Collection = { name: collection.name, documents: new Set<Document>() };
  for (const document of collection.documents) {
    cloneCollection.documents.add(deepCloneDocument(document));
  }
  return cloneCollection;
}

/**
 * Creates a deepclone of a Document object
 */
export function deepCloneDocument(document: Document): Document {
  const cloneDocument: Document = new Set<Field>();
  for (const field of document) {
    cloneDocument.add(cloneField(field));
  }
  return cloneDocument;
}

/**
 * Creates a clone of a Field object
 */
export function cloneField(field: Field): Field {
  return { name: field.name, value: field.value };
}
