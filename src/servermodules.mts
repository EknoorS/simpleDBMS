// @author Mats Vanhamel
// @date 2024-11-25

import { type Document, type Collection, type Field, type Value, Database, type FieldBTreeKey } from './simpledbms.mjs';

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
// export function filter(_collectionName: string, _fieldName: string, startValue: Value, endValue: Value): Promise<Array<Document>> {
//   const btreeKey: FieldBTreeKey = { value: startValue, id: false };
//   const cursor = await db.createCursor(collectionName, fieldName, btreeKey, sortOrder);
//   const sortedCollection: Array<Document> = new Array<Document>();

//   while (!cursor.isDoneTraversing()){
//     sortedCollection.push(await cursor.retrieveDocument() as Document);
//     await cursor.advanceCursor();
//   }

//   return sortedCollection;
// }

/**
 * join collections when given cursor objects to these collections
 * EVENTUAL IMPLEMENTATION WILL NOT TAKE CURSORS AS INPUT, BUT RETRIEVE CURSORS FROM simpledbms.mts THROUGH COLLECTION NAMES
 */
export async function naturalJoin(
  db: Database,
  collectionName1: string,
  collectionName2: string,
  fieldName1: string,
  fieldName2: string,
): Promise<Collection> {
  const btreeKey: FieldBTreeKey = { value: false, id: false };
  const cursor1 = await db.createCursor(collectionName1, fieldName1, btreeKey, true);

  const joinedCollection: Collection = { name: 'joinedCollection', documents: new Set<Document>() };

  while (!cursor1.isDoneTraversing()) {
    const item1: Document | undefined = await cursor1.retrieveDocument();
    let doc1: Document;
    if (item1 !== undefined) {
      doc1 = item1;
    } else {
      throw new Error('Retrieved unexpected undefined value from cursor');
    }
    const cursor2 = await db.createCursor(collectionName2, fieldName2, btreeKey, true);
    while (!cursor2.isDoneTraversing()) {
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
    if (compare === -1) {
      await cursor1.advanceCursor();
      currentDoc1 = await cursor1.retrieveDocument();
      if (currentDoc1 !== undefined) {
        currentValue1 = getValueOfField(currentDoc1, fieldName1);
      }
    } else if (compare === 1) {
      await cursor2.advanceCursor();
      currentDoc2 = await cursor2.retrieveDocument();
      if (currentDoc2 !== undefined) {
        currentValue2 = getValueOfField(currentDoc2, fieldName2);
      }
    } else {
      joinedCollection.documents.add(joinDocumentsOn(currentDoc1 as Document, currentDoc2 as Document, fieldNameMap));
      const oldDoc1: Document = deepCloneDocument(currentDoc1 as Document);
      const oldValue1: Value = currentValue1;
      await cursor1.advanceCursor();
      currentDoc1 = await cursor1.retrieveDocument();
      if (currentDoc1 !== undefined) {
        currentValue1 = getValueOfField(currentDoc1, fieldName1);
      }
      if (currentValue1 === oldValue1 && currentDoc1 !== undefined) {  // if consecutive values for collection1 are equal, join all of the documents with this value to currentDoc2, advance cursor2 and create a new cursor1 at the beginning of this value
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
            while (currentValue2 === oldValue2 && !cursor2.isDoneTraversing()) {
              joinedCollection.documents.add(
                joinDocumentsOn(oldDoc1, currentDoc2 as Document, fieldNameMap),
              );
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
function compareValues(value1: Value, value2: Value): number {
  const typeRanking = new Array<string>('boolean', 'number', 'string'); // Determine which types are ranked 'higher' than others => further in the list == higher ranking
  const type1 = typeof value1;
  const type2 = typeof value2;
  const type1index = typeRanking.indexOf(type1);
  const type2index = typeRanking.indexOf(type2);

  if (type1index < type2index) {
    return -1; // value2 has a higher ranked type
  } else if (type1index > type2index) {
    return 1; // value1 has a higher ranked type
  } else {
    switch (
      typeof value1 // both values have same type, consider each case
    ) {
      case 'string':
        return value1.localeCompare(value2 as string);
      case 'number':
        if (value1 < (value2 as number)) {
          return -1;
        } else if (value1 > (value2 as number)) {
          return 1;
        } else {
          return 0;
        }
      case 'boolean':
        if (value1 === (value2 as boolean)) {
          return 0;
        } else if (value1 && !(value2 as boolean)) {
          return 1;
        } else {
          return -1;
        }
    }
  }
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
