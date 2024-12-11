// @author Mats Vanhamel
// @date 2024-12-4

import { type Document, type Collection, type Field, type Value, Database, type FieldBTreeKey } from './simpledbms.mjs';
export type Operation = 'MAX' | 'MIN' | 'SUM' | 'COUNT';
/**
 * Projects collection onto new collection with documents containing only the desired fields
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
 * Sorting operation for non-traversable fields, giving all documents of a certain collection in
 * ascending or descending order according to the given field's value. Documents which do not
 * contain the given field are not returned.
 * @param db The database in which to perform the sort operation
 * @param collectionName The name of the collection on which to perform the sort operation
 * @param fieldName The name of the non-traversable field by which to sort
 * @param sortOrder Set to true to sort in ascending order, false for descending order
 * @returns An array of sorted documents, excluding documents not containing fieldName
 */
export async function sortNonTraversable(
  db: Database,
  collectionName: string,
  fieldName: string,
  sortOrder: boolean,
): Promise<Array<Document>> {
  const collection = (await db.getCollection(collectionName)) as Collection;
  const arrayOfDocuments: Array<Document> = Array.from(collection.documents);
  return arrayOfDocuments
    .filter((item) => documentContainsFieldName(item, fieldName))
    .sort(
      (a, b) =>
        (sortOrder ? 1 : -1) *
        (compareValues(getValueOfField(a, fieldName) as Value, getValueOfField(b, fieldName) as Value) === 0
          ? compareValues(getValueOfField(a, 'id') as Value, getValueOfField(b, 'id') as Value)
          : compareValues(getValueOfField(a, fieldName) as Value, getValueOfField(b, fieldName) as Value)),
    );
}

/**
 * Sorting operation for traversable fields, giving all documents of a certain collection in
 * ascending or descending order according to the given field's value. Documents which do not
 * contain the given field are not returned.
 * @param db The database in which to perform the sort operation
 * @param collectionName The name of the collection on which to perform the sort operation
 * @param fieldName The name of the traversable field by which to sort
 * @param sortOrder Set to true to sort in ascending order, false for descending order
 * @returns An array of sorted documents, excluding documents not containing fieldName
 */
export async function sortTraversable(
  db: Database,
  collectionName: string,
  fieldName: string,
  sortOrder: boolean,
): Promise<Array<Document>> {
  const btreeKey: FieldBTreeKey = { value: sortOrder ? false : '\uFFFF', id: sortOrder ? false : '\uFFFF' };
  // '\uFFFF' is the highest ranked unicode character, setting the cursor at the highest possible value in the database (assuming '\uFFFF' is not in the database)
  const cursor = await db.createCursor(collectionName, fieldName, btreeKey, sortOrder);
  const sortedCollection: Array<Document> = new Array<Document>();

  while (!cursor.isDoneTraversing()) {
    sortedCollection.push((await cursor.retrieveDocument()) as Document);
    await cursor.advanceCursor();
  }

  return sortedCollection;
}

/**
 * Filter operation for a non-traversable field, keeping only documents for which the value of a given field lies between a
 * given start and end value, if a document does not contain this field it is discarded
 * @param db The database in which to perform the filter operation
 * @param collectionName The collection on which to perform the filter operation
 * @param fieldName The name of the non-traversable field by which the documents will be filtered
 * @param startValue The lowest value allowed for the value of fieldName, inclusive
 * @param endValue The highest value allowed for the value of fieldName, inclusive
 * @returns An array of sorted documents, containing only documents for which the value of fieldName lies in the given range
 */
export async function filterNonTraversable(
  db: Database,
  collectionName: string,
  fieldName: string,
  startValue: Value,
  endValue: Value,
): Promise<Array<Document>> {
  if (compareValues(startValue, endValue) > 0) {
    throw new Error('Start value must be lower or equal to end value');
  }

  const collection = (await db.getCollection(collectionName)) as Collection;
  const arrayOfDocuments: Array<Document> = Array.from(collection.documents);

  return arrayOfDocuments
    .filter((item) => documentContainsFieldName(item, fieldName))
    .filter(
      (item) =>
        compareValues(getValueOfField(item, fieldName) as Value, startValue) >= 0 &&
        compareValues(getValueOfField(item, fieldName) as Value, endValue) <= 0,
    )
    .sort((a, b) =>
      compareValues(getValueOfField(a, fieldName) as Value, getValueOfField(b, fieldName) as Value) === 0
        ? compareValues(getValueOfField(a, 'id') as Value, getValueOfField(b, 'id') as Value)
        : compareValues(getValueOfField(a, fieldName) as Value, getValueOfField(b, fieldName) as Value),
    );
}

/**
 * Filter operation for a traversable field, keeping only documents for which the value of a given field lies between a
 * given start and end value, if a document does not contain this field it is discarded
 * @param db The database in which to perform the filter operation
 * @param collectionName The collection on which to perform the filter operation
 * @param fieldName The name of the traversable field by which the documents will be filtered
 * @param startValue The lowest value allowed for the value of fieldName, inclusive
 * @param endValue The highest value allowed for the value of fieldName, inclusive
 * @returns An array of sorted documents, containing only documents for which the value of fieldName lies in the given range
 */
export async function filterTraversable(
  db: Database,
  collectionName: string,
  fieldName: string,
  startValue: Value,
  endValue: Value,
): Promise<Array<Document>> {
  if (compareValues(startValue, endValue) > 0) {
    throw new Error('Start value must be lower or equal to end value');
  }

  const btreeKey: FieldBTreeKey = { value: startValue, id: false };
  const cursor = await db.createCursor(collectionName, fieldName, btreeKey, true);
  const filteredCollection: Array<Document> = new Array<Document>();

  while (!cursor.isDoneTraversing()) {
    const currentDoc = (await cursor.retrieveDocument()) as Document;
    const currentValue = getValueOfField(currentDoc, fieldName) as Value;
    if (compareValues(currentValue, endValue) <= 0) {
      filteredCollection.push(currentDoc);
    } else {
      break;
    }
    await cursor.advanceCursor();
  }

  return filteredCollection;
}

/**
 * Perform a joining operation on two collections, combining documents which match on every given fieldname-pairs
 * and returning these as a new collection, removing the original field of collection2. For any matching field
 * names which are not joined upon, one gets changed to ensure field names remain unique.
 * @param db The database in which to perform the join operation
 * @param collectionName1 The name of the first collection for the join operation, which keeps all field names
 * @param collectionName2 The name of the second collection for the join operation, which loses all joined upon
 * field names and for which any other duplicate field names get renamed in the output
 * @param fieldNames A map of (non-)traversable fieldnames of collection2 onto fieldnames collection1 representing
 * all pairs of fields by which to join the two collections
 * @returns The joined collection with name "collectionName1 join collectionName2"
 */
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

/**
 * Perform a joining operation on two collections, combining documents which match on a given traversable fieldname-pair
 * and returning these as a new collection, removing the original field of collection2. For any matching field
 * names which are not joined upon, one gets changed to ensure field names remain unique.
 * @param db The database in which to perform the join operation
 * @param collectionName1 The name of the first collection for the join operation, which keeps all field names
 * @param collectionName2 The name of the second collection for the join operation, which loses all joined upon
 * field names and for which any other duplicate field names get renamed in the output
 * @param travFieldName1 The name of the traversable field of collection1 on which to perform the join operation
 * @param travFieldName2 The name of the traversable field of collection2 on which to perform the join operation
 * @param otherFieldNameMap A map of (non-)traversable fieldnames of !collection2 onto fieldnames of collection1! representing
 * all pairs of fields by which to join the two collections NOT including the traversable field names given by
 * travFieldName1 and travFieldName2
 * @returns The joined collection with name "collectionName1 join collectionName2"
 */
export async function joinOnTraversables(
  db: Database,
  collectionName1: string,
  collectionName2: string,
  travFieldName1: string,
  travFieldName2: string,
  otherFieldNameMap: Map<string, string>,
): Promise<Collection> {
  const btreeKey: FieldBTreeKey = { value: false, id: false };
  const cursor1 = await db.createCursor(collectionName1, travFieldName1, btreeKey, true);
  const cursor2 = await db.createCursor(collectionName2, travFieldName2, btreeKey, true);
  const allFieldNameMap: Map<string, string> = new Map(otherFieldNameMap);
  allFieldNameMap.set(travFieldName2, travFieldName1);

  const joinedCollection: Collection = {
    name: collectionName1 + ' join ' + collectionName2,
    documents: new Set<Document>(),
  };

  let currentDoc1: Document | undefined = await cursor1.retrieveDocument();
  let currentDoc2: Document | undefined = await cursor2.retrieveDocument();
  let currentValue1: Value = getValueOfField(currentDoc1 as Document, travFieldName1) as Value;
  let currentValue2: Value = getValueOfField(currentDoc2 as Document, travFieldName2) as Value;

  while (!(cursor1.isDoneTraversing() || cursor2.isDoneTraversing())) {
    const compare: number = compareValues(currentValue1, currentValue2);
    if (compare < 0) {
      // First value is smaller, advance first cursor
      await cursor1.advanceCursor();
      currentDoc1 = await cursor1.retrieveDocument();
      if (currentDoc1 !== undefined) {
        currentValue1 = getValueOfField(currentDoc1, travFieldName1) as Value;
      }
    } else if (compare > 0) {
      // Second value is smaller, advance second cursor
      await cursor2.advanceCursor();
      currentDoc2 = await cursor2.retrieveDocument();
      if (currentDoc2 !== undefined) {
        currentValue2 = getValueOfField(currentDoc2, travFieldName2) as Value;
      }
    } else {
      const compValue = currentValue1;
      const equalDocuments1 = new Array<Document>();
      const equalDocuments2 = new Array<Document>();

      while (currentValue1 === compValue && !cursor1.isDoneTraversing()) {
        equalDocuments1.push(currentDoc1!);
        await cursor1.advanceCursor();
        currentDoc1 = await cursor1.retrieveDocument();
        if (currentDoc1 !== undefined) {
          currentValue1 = getValueOfField(currentDoc1, travFieldName1) as Value;
        }
      }

      while (currentValue2 === compValue && !cursor2.isDoneTraversing()) {
        equalDocuments2.push(currentDoc2!);
        await cursor2.advanceCursor();
        currentDoc2 = await cursor2.retrieveDocument();
        if (currentDoc2 !== undefined) {
          currentValue2 = getValueOfField(currentDoc2, travFieldName2) as Value;
        }
      }

      for (const doc1 of equalDocuments1) {
        for (const doc2 of equalDocuments2) {
          if (documentValuesMatching(doc2, doc1, otherFieldNameMap)) {
            joinedCollection.documents.add(joinDocumentsOn(doc1, doc2, allFieldNameMap));
          }
        }
      }
    }
  }
  return joinedCollection;
}

export async function groupOnTraversable(
  db: Database,
  collectionName: string,
  groupFieldName: string,
  operateFieldName: string,
  operation: Operation,
): Promise<Array<Document>> {
  const btreeKey: FieldBTreeKey = { value: false, id: false };
  const cursor = await db.createCursor(collectionName, groupFieldName, btreeKey, true);
  const groupedCollection: Array<Document> = new Array<Document>();

  let groupingValue: Value | undefined = undefined;
  let operationResult: number | undefined = undefined;
  while (!cursor.isDoneTraversing()) {
    const currentDoc: Document = (await cursor.retrieveDocument()) as Document;
    const currentGroup: Value = getValueOfField(currentDoc, groupFieldName) as Value;
    const currentValue: Value | undefined = getValueOfField(currentDoc, operateFieldName);
    if (groupingValue === undefined) {
      groupingValue = currentGroup;
    } else if (currentGroup !== groupingValue) {
      if (operationResult !== undefined) {
        groupedCollection.push(
          new Set<Field>([
            { name: 'id', value: groupingValue },
            { name: operation, value: operationResult },
          ]),
        );
      }
      groupingValue = currentGroup;
      operationResult = undefined;
    }
    if (currentValue !== undefined) {
      if (operation === 'COUNT') {
        if (operationResult === undefined) {
          operationResult = 1;
        } else {
          operationResult++;
        }
      } else if (typeof currentValue === 'number') {
        if (operationResult === undefined) {
          operationResult = currentValue;
        } else {
          switch (operation) {
            case 'MIN':
              if (currentValue < operationResult) {
                operationResult = currentValue;
              }
              break;
            case 'MAX':
              if (currentValue > operationResult) {
                operationResult = currentValue;
              }
              break;
            case 'SUM':
              operationResult += currentValue;
              break;
          }
        }
      }
    }

    await cursor.advanceCursor();
  }

  if (operationResult !== undefined && groupingValue !== undefined) {
    groupedCollection.push(
      new Set<Field>([
        { name: 'id', value: groupingValue },
        { name: operation, value: operationResult },
      ]),
    );
  }

  return groupedCollection;
}

export async function groupOnNonTraversable(
  db: Database,
  collectionName: string,
  groupFieldName: string,
  operateFieldName: string,
  operation: Operation,
): Promise<Array<Document>> {
  const groupMap: Map<Value, number> = new Map<Value, number>();
  const coll: Collection = (await db.getCollection(collectionName)) as Collection;
  for (const doc of coll.documents) {
    const currentGroupVal: Value | undefined = getValueOfField(doc, groupFieldName);
    const currentOpVal: Value | undefined = getValueOfField(doc, operateFieldName);
    if (currentGroupVal !== undefined && currentOpVal !== undefined) {
      if (operation === 'COUNT') {
        groupMap.set(currentGroupVal, (groupMap.get(currentGroupVal) ?? 0) + 1);
      } else if (typeof currentOpVal === 'number') {
        if (!groupMap.has(currentGroupVal)) {
          groupMap.set(currentGroupVal, currentOpVal);
        } else {
          const prevValue = groupMap.get(currentGroupVal) as number;
          switch (operation) {
            case 'MIN':
              if (currentOpVal < prevValue) {
                groupMap.set(currentGroupVal, currentOpVal);
              }
              break;
            case 'MAX':
              if (currentOpVal > prevValue) {
                groupMap.set(currentGroupVal, currentOpVal);
              }
              break;
            case 'SUM':
              groupMap.set(currentGroupVal, prevValue + currentOpVal);
              break;
          }
        }
      }
    }
  }
  const resultDocs = new Array<Document>();
  for (const keyValue of groupMap) {
    resultDocs.push(
      new Set<Field>([
        { name: 'id', value: keyValue[0] },
        { name: operation, value: keyValue[1] },
      ]),
    );
  }

  return resultDocs;
}

/**
 * Combines the fields of two given documents as a new document if they match values on all
 * given fieldname-pairs, otherwise returns an empty document. All fieldnames of targetDoc
 * are kept, while any of the joining fieldnames of sourceDoc are removed. For any matching field
 * names which are not joined upon, the name the field originating from sourceDoc gets changed
 * to ensure field names remain unique.
 * @param targetDocInput The document of the join operation of which all fieldnames are kept
 * @param sourceDocInput The document of the join operation of which joining fieldnames are
 * discarded and duplicate fieldnames are altered
 * @param fieldNames A map of fieldnames of sourceDoc onto targetDoc, representing
 * all pairs of fields by which to join the two documents
 * @returns The joined document of targetDocInput and sourceDocInput
 */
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

  const idField1 = getField(targetDoc, 'id');
  const idField2 = getField(targetDoc, 'id_2');
  if (idField1 !== undefined && idField2 !== undefined) {
    const concatID = idField1.value.toString() + ' - ' + idField2.value.toString();
    targetDoc.delete(idField1);
    targetDoc.delete(idField2);
    targetDoc.add({ name: 'id', value: concatID });
  }

  return targetDoc;
}

/**
 * Return true if a Document contains the given fieldName
 */
function documentContainsFieldName(doc: Document, fieldName: string): boolean {
  for (const field of doc) {
    if (field.name === fieldName) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the set of all field names present in a given collection
 */
export async function getCollectionFieldNames(db: Database, collectionName: string): Promise<Set<string>> {
  const coll: Collection = (await db.getCollection(collectionName)) as Collection;
  const fieldNames = new Set<string>();
  for (const doc of coll.documents) {
    for (const field of doc) {
      fieldNames.add(field.name);
    }
  }
  return fieldNames;
}

/**
 * Returns the set of all field names which would be obtained after performing a join operation between the given collections
 */
export async function getJoinFieldNames(
  db: Database,
  collectionName1: string,
  collectionName2: string,
  collection2JoinFieldNames: Set<string>,
): Promise<Set<string>> {
  const fieldNames1 = await getCollectionFieldNames(db, collectionName1);
  const fieldNames2 = await getCollectionFieldNames(db, collectionName2);
  const resultFieldNames = new Set<string>(fieldNames1);

  for (let fieldName of fieldNames2.difference(collection2JoinFieldNames)) {
    while (resultFieldNames.has(fieldName)) {
      fieldName = fieldName + '_2';
    }
    resultFieldNames.add(fieldName);
  }
  resultFieldNames.delete('id_2');
  return resultFieldNames;
}

/**
 * Compares two Value objects, where string > number > bool, strings are compared
 * alphabetically, numbers in size, and true > false. Outputs a positive number
 * if v1 > v2, a negative number if v1 < v2, and 0 if v1 === v2
 */
function compareValues(v1: Value, v2: Value): number {
  if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
  if (typeof v1 === 'number') return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : v1 - v2;
  return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
}

function getField(doc: Document, fieldName: string): Field | undefined {
  for (const field of doc) {
    if (field.name === fieldName) {
      return field;
    }
  }
  return undefined;
}

/**
 * Returns the value linked to the given fieldname inside a document, or undefined
 * if the document doesn't contain this field
 */
export function getValueOfField(doc: Document, fieldName: string): Value | undefined {
  return getField(doc, fieldName)?.value;
}

export function documentValuesMatching(doc1: Document, doc2: Document, fieldNamePairs: Map<string, string>): boolean {
  for (const fieldPair of fieldNamePairs) {
    const val1 = getValueOfField(doc1, fieldPair[0]);
    const val2 = getValueOfField(doc2, fieldPair[1]);
    if (val1 !== val2) {
      return false;
    }
  }
  return true;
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
