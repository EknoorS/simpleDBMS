// @author Mats Vanhamel
// @date 2024-12-4

import { type Document, type Collection, type Field, type Value, Database, type FieldBTreeKey } from './simpledbms.mjs';

/**
 * Creates a new collection containing only the documents which have a certain field defined
 * @param collection The collection which is to be grouped
 * @param fieldName The field by which the collection is grouped
 * @returns The grouped collection as a new Collection object
 */
// export function groupBy(collection: Collection, fieldName: string): Collection {
//   const filteredCollection: Collection = {
//     name: collection.name,
//     documents: new Set<Document>(),
//   };
//   for (const document of collection.documents) {
//     for (const field of document) {
//       if (field.name === fieldName) {
//         filteredCollection.documents.add(deepCloneDocument(document));
//       }
//     }
//   }
//   return filteredCollection;
// }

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
 * Unimplemented sort
 */
export async function sort(
  db: Database,
  collectionName: string,
  fieldName: string,
  sortOrder: boolean,
): Promise<Array<Document>> {
  const btreeKey: FieldBTreeKey = { value: false, id: false };
  const cursor = await db.createCursor(collectionName, fieldName, btreeKey, sortOrder);
  const sortedCollection: Array<Document> = new Array<Document>();

  while (!cursor.isDoneTraversing()) {
    sortedCollection.push((await cursor.retrieveDocument()) as Document);
    await cursor.advanceCursor();
  }

  return sortedCollection;
}

/**
 * Unimplemented filter
 */
export async function filter(db: Database, collectionName: string, fieldName: string, startValue: Value, endValue: Value): Promise<Array<Document>> {
  const btreeKey: FieldBTreeKey = { value: startValue, id: false };
  const cursor = await db.createCursor(collectionName, fieldName, btreeKey, true);
  const filteredCollection: Array<Document> = new Array<Document>();

  if(compareValues(startValue, endValue) > 0){
    throw new Error("Start value must be lower or equal to end value");
  }

  while (!cursor.isDoneTraversing()) {
    const currentDoc = await cursor.retrieveDocument() as Document;
    const currentValue = getValueOfField(currentDoc, fieldName);
    if (compareValues(currentValue, endValue) <= 0) {
      filteredCollection.push(currentDoc);
    } else {
      break;
    }
    await cursor.advanceCursor();
  }

  return filteredCollection;
}

export async function joinOnNonTraversables(
  db: Database,
  collectionName1: string,
  collectionName2: string,
  fieldNames: Map<string, string>,
): Promise<Collection> {
  const joinedCollection: Collection = {
    name: collectionName1 + ' join ' + collectionName2,
    documents: new Set<Document>(),
  };

  const collection1 = await db.getCollection(collectionName1);
  const collection2 = await db.getCollection(collectionName2);
  if (collection1 !== undefined && collection2 !== undefined) {
    for (const doc1 of collection1.documents) {
      for (const doc2 of collection2.documents) {
        const joinedDoc = joinDocumentsOn(doc1, doc2, fieldNames);
        if (joinedDoc.size > 0) {
          joinedCollection.documents.add(joinedDoc);
        }
      }
    }
  } else {
    throw new Error('Retrieved undefined collection');
  }

  return joinedCollection;
}

export async function joinOnTraversables(
  db: Database,
  collectionName1: string,
  collectionName2: string,
  fieldName1: string,
  fieldName2: string,
): Promise<Collection> {
  const btreeKey: FieldBTreeKey = { value: false, id: false };
  let cursor1 = await db.createCursor(collectionName1, fieldName1, btreeKey, true);
  const cursor2 = await db.createCursor(collectionName2, fieldName2, btreeKey, true);
  const fieldNameMap: Map<string, string> = new Map<string, string>([[fieldName2, fieldName1]]);

  const joinedCollection: Collection = {
    name: collectionName1 + ' join ' + collectionName2,
    documents: new Set<Document>(),
  };

  let currentDoc1: Document | undefined = await cursor1.retrieveDocument();
  let currentDoc2: Document | undefined = await cursor2.retrieveDocument();
  let currentValue1: Value = getValueOfField(currentDoc1 as Document, fieldName1);
  let currentValue2: Value = getValueOfField(currentDoc2 as Document, fieldName2);

  while (!(cursor1.isDoneTraversing() || cursor2.isDoneTraversing())) {
    const compare: number = compareValues(currentValue1, currentValue2);
    if (compare < 0) {
      // First value is smaller, advance first cursor
      await cursor1.advanceCursor();
      currentDoc1 = await cursor1.retrieveDocument();
      if (currentDoc1 !== undefined) {
        currentValue1 = getValueOfField(currentDoc1, fieldName1);
      }
    } else if (compare > 0) {
      // Second value is smaller, advance second cursor
      await cursor2.advanceCursor();
      currentDoc2 = await cursor2.retrieveDocument();
      if (currentDoc2 !== undefined) {
        currentValue2 = getValueOfField(currentDoc2, fieldName2);
      }
    } else {
      // Values are equal, add to joined collection
      joinedCollection.documents.add(joinDocumentsOn(currentDoc1 as Document, currentDoc2 as Document, fieldNameMap));
      const oldDoc1: Document = deepCloneDocument(currentDoc1 as Document);
      const oldValue1: Value = currentValue1;
      await cursor1.advanceCursor();
      currentDoc1 = await cursor1.retrieveDocument();
      if (currentDoc1 !== undefined) {
        currentValue1 = getValueOfField(currentDoc1, fieldName1);
      }
      if (currentValue1 === oldValue1 && currentDoc1 !== undefined) {
        // if consecutive values for collection1 are equal, join all of the documents with this value to currentDoc2, advance cursor2 and create a new cursor1 at the beginning of this value
        while (currentValue1 === oldValue1 && !cursor1.isDoneTraversing()) {
          joinedCollection.documents.add(
            joinDocumentsOn(currentDoc1 as Document, currentDoc2 as Document, fieldNameMap),
          );
          await cursor1.advanceCursor();
          currentDoc1 = await cursor1.retrieveDocument();
          if (currentDoc1 !== undefined) {
            currentValue1 = getValueOfField(currentDoc1, fieldName1);
          }
        }
        const btreeKeyConsecVal: FieldBTreeKey = { value: oldValue1, id: false }; // FieldBTreeKey placing cursor at the beginning of this value
        cursor1 = await db.createCursor(collectionName1, fieldName1, btreeKeyConsecVal, true);
        currentDoc1 = await cursor1.retrieveDocument();
        if (currentDoc1 !== undefined) {
          currentValue1 = getValueOfField(currentDoc1, fieldName1);
        }

        await cursor2.advanceCursor();
        currentDoc2 = await cursor2.retrieveDocument();
        if (currentDoc2 !== undefined) {
          currentValue2 = getValueOfField(currentDoc2, fieldName2);
        }
      } else {
        const oldValue2: Value = currentValue2;
        await cursor2.advanceCursor();
        currentDoc2 = await cursor2.retrieveDocument();
        if (currentDoc2 !== undefined) {
          currentValue2 = getValueOfField(currentDoc2, fieldName2);
          if (currentValue2 === oldValue2) {
            // If consecutive values for collection2 are equal, join all of the documents with this value to oldDoc1
            while (currentValue2 === oldValue2 && !cursor2.isDoneTraversing()) {
              joinedCollection.documents.add(joinDocumentsOn(oldDoc1, currentDoc2 as Document, fieldNameMap));
              await cursor2.advanceCursor();
              currentDoc2 = await cursor2.retrieveDocument();
              if (currentDoc2 !== undefined) {
                currentValue2 = getValueOfField(currentDoc2, fieldName2);
              }
            }
          }
        }
      }
    }
  }
  return joinedCollection;
}

export function joinDocumentsOn(
  targetDocInput: Document,
  sourceDocInput: Document,
  fieldNames: Map<string, string>,
): Document {
  const targetDoc = deepCloneDocument(targetDocInput);
  const sourceDoc = deepCloneDocument(sourceDocInput);
  let count = 0;
  for (const sourceField of sourceDoc) {
    if (fieldNames.has(sourceField.name)) {
      let targetHasFieldName = false;
      for (const targetField of targetDoc) {
        if (targetField.name === fieldNames.get(sourceField.name)) {
          if (targetField.value !== sourceField.value) {
            return new Set<Field>(); // join fields not matching => empty join
          }
          targetHasFieldName = true;
          break;
        }
      }
      if (!targetHasFieldName) {
        throw new Error('target document did not have required fieldname for join');
      }
      count++;
    } else {
      while (documentContainsFieldName(targetDoc, sourceField.name)) {
        sourceField.name = sourceField.name + '_2';
      }
      targetDoc.add(sourceField);
    }
  }
  if (count !== fieldNames.size) {
    throw new Error('source document did not have required fieldname for join');
  }
  return targetDoc;
}

function documentContainsFieldName(doc: Document, fieldName: string): boolean {
  for (const field of doc) {
    if (field.name === fieldName) {
      return true;
    }
  }
  return false;
}

/**
 *
 * @param value1
 * @param value2
 * @returns -1 if value1 < value2, 0 if value1 == value2, 1 if value1 > value2
 */
function compareValues(v1: Value, v2: Value): number {
  if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
  if (typeof v1 === 'number') return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : v1 - v2;
  return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
}

export function getValueOfField(doc: Document, fieldName: string): Value {
  for (const field of doc) {
    if (field.name === fieldName) {
      return field.value;
    }
  }
  throw new Error('Field of this name does not exist in given document');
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
