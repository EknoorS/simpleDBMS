// @author Mats Vanhamel, Ward Van Nuffelen, Arnaud Vauterin
// @date 2025-3-18

import {
  type Document,
  type Collection,
  type Field,
  type Value,
  Database,
  type FieldBTreeKey,
  Cursor,
  type CollectionPermissionSchema,
} from '../simpledbms.mjs';
import type { userAuth } from './login.mjs';
export type Operation = 'MAX' | 'MIN' | 'SUM' | 'COUNT';

const DATA_PROCESSING_PERMISSION: keyof CollectionPermissionSchema = 'read';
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
      if (!fieldNames.has(field[0])) {
        document.delete(field[0]);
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
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);

  const collection = (await db.getCollection(collectionName, transactionID)) as Collection;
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
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);
  const btreeKey: FieldBTreeKey = { value: sortOrder ? false : '\uFFFF', id: sortOrder ? false : '\uFFFF' };
  // '\uFFFF' is the highest ranked unicode character, setting the cursor at the highest possible value in the database (assuming '\uFFFF' is not in the database)
  const cursor = await db.createCursor(
    collectionName,
    fieldName,
    btreeKey,
    undefined,
    sortOrder,
    undefined,
    true,
    transactionID,
  );
  const sortedCollection: Array<Document> = new Array<Document>();

  while (!cursor.isDoneTraversing(transactionID)) {
    sortedCollection.push((await cursor.retrieveDocument(transactionID)) as Document);
    await cursor.advanceCursor(transactionID);
  }

  return sortedCollection;
}

/**
 * Sorting operation for traversable fields, giving documents from document that
 * has startValue and startId until the "amount" documents after.
 * Ascending or descending order according to sortOrder. Documents which do not
 * contain the given field are not returned. Start should be strictly lower than end for
 * ascending, en vice versa for descending. Inclusivity of the first document can
 * be chosen by changing inclusive.
 * @param db The database in which to perform the sort operation
 * @param collectionName The name of the collection on which to perform the sort operation
 * @param fieldName The name of the traversable field by which to sort
 * @param sortOrder Set to true to sort in ascending order, false for descending order
 * @param startValue First value of the field of the document that is wanted
 * @param startId The value of the id field of the first document that is wanted, excluded
 * @param amount the amount of documents wanted
 * @param inclusive should the page include the first document
 * @returns An array of sorted documents, excluding documents not containing fieldName
 */
export async function sortTraversablePaginated(
  db: Database,
  collectionName: string,
  fieldName: string,
  sortOrder: boolean,
  startValue: Value,
  startId: Value,
  amount: number,
  transactionID: number | undefined,
  inclusive: boolean = true,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);
  if (amount <= 0) {
    throw new Error('amount of documents must be positive');
  }
  const btreeKey: FieldBTreeKey = { value: startValue, id: startId };
  const cursor = await db.createCursor(
    collectionName,
    fieldName,
    btreeKey,
    undefined,
    sortOrder,
    undefined,
    inclusive,
    transactionID,
  );
  const sortedCollection: Array<Document> = new Array<Document>();
  let index = 0;
  while (!cursor.isDoneTraversing(transactionID) && index < amount) {
    sortedCollection.push((await cursor.retrieveDocument(transactionID)) as Document);
    await cursor.advanceCursor(transactionID);
    index++;
  }
  return sortedCollection;
}

/**
 * Function retrieves a subset of documents from a collection. Is used for pagination.
 * The subset of the documents will be from the document with startid
 * and returns the "amount" of documents after. Inclusivity of the first document can
 * be chosen by changing inclusive.
 * @param db the database in which to paginate
 * @param collectionName the collection in which to paginate
 * @param sortOrder ascending (true) descending (false)
 * @param startId the first document wanted, included
 * @param amount the last document wanted, excluded
 * @param inclusive should the page include the first document
 * @returns array of documents
 */
export async function paginate(
  db: Database,
  collectionName: string,
  sortOrder: boolean,
  startId: Value,
  amount: number,
  transactionID: number | undefined,
  inclusive: boolean = true,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);
  if (amount <= 0) {
    throw new Error('amount of documents must be positive');
  }
  const btreeKey: FieldBTreeKey = { value: startId, id: startId };
  const cursor = await db.createCursor(
    collectionName,
    'id',
    btreeKey,
    undefined,
    sortOrder,
    undefined,
    inclusive,
    transactionID,
  );
  const page = new Array<Document>();
  let index = 0;
  while (!cursor.isDoneTraversing(transactionID) && index < amount) {
    page.push((await cursor.retrieveDocument(transactionID)) as Document);
    await cursor.advanceCursor(transactionID);
    index++;
  }
  return page;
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
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);
  if (compareValues(startValue, endValue) > 0) {
    throw new Error('Start value must be lower or equal to end value');
  }

  const collection = (await db.getCollection(collectionName, transactionID)) as Collection;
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
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);
  if (compareValues(startValue, endValue) > 0) {
    throw new Error('Start value must be lower or equal to end value');
  }

  const btreeKey: FieldBTreeKey = { value: startValue, id: false };
  const cursor = await db.createCursor(
    collectionName,
    fieldName,
    btreeKey,
    undefined,
    true,
    undefined,
    true,
    transactionID,
  );
  const filteredCollection: Array<Document> = new Array<Document>();

  while (!cursor.isDoneTraversing(transactionID)) {
    const currentDoc = (await cursor.retrieveDocument(transactionID)) as Document;
    const currentValue = getValueOfField(currentDoc, fieldName) as Value;
    if (compareValues(currentValue, endValue) <= 0) {
      filteredCollection.push(currentDoc);
    } else {
      break;
    }
    await cursor.advanceCursor(transactionID);
  }

  return filteredCollection;
}

/**
 * Filter operation for a traversable field, keeping only documents for which the value of a given field lies between a
 * given start and end value, if a document does not contain this field it is discarded. Within this filter, this function
 * returns a "page". The page goes from startId startValue until "amount" of documents after. Inclusivity of the
 * first document can be chosen with inclusive.
 * @param db The database in which to perform the filter operation
 * @param collectionName The collection on which to perform the filter operation
 * @param fieldName The name of the traversable field by which the documents will be filtered
 * @param startValue The lowest value allowed for the value of fieldName, inclusive
 * @param endValue The highest value allowed for the value of fieldName, inclusive
 * @param sortOrder ascending (true) descending (false)
 * @param startIdPage The id of the first document wanted (excluded)
 * @param startValuePage The field value of the first document wanted (excluded)
 * @param amount the amount of documents in a page
 * @param inclusive should the first document be included
 * @returns An array of sorted documents, containing only documents for which the value of fieldName lies in the given range
 */
export async function filterTraversablePaginated(
  db: Database,
  collectionName: string,
  fieldName: string,
  startValue: Value,
  endValue: Value,
  sortOrder: boolean,
  startIdPage: Value,
  startValuePage: Value,
  amount: number,
  transactionID: number | undefined,
  inclusive: boolean = true,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);
  if (sortOrder) {
    if (compareValues(startValue, startValuePage) > 0) {
      throw new Error('Starting value should be higher than starting value of filter');
    }
    if (compareValues(startValuePage, endValue) > 0) {
      throw new Error('Starting value should be lower than end value of filter');
    }
  } else {
    if (compareValues(startValuePage, startValue) > 0) {
      throw new Error('Starting value should be lower than starting value of filter');
    }
    if (compareValues(endValue, startValuePage) > 0) {
      throw new Error('Starting value should be higher than end value of filter');
    }
  }

  const btreeKey: FieldBTreeKey = { value: startValuePage, id: startIdPage };
  const btreeKeyEnd: FieldBTreeKey = { value: endValue, id: sortOrder ? '\uFFFF' : false };
  const cursor = await db.createCursor(
    collectionName,
    fieldName,
    btreeKey,
    btreeKeyEnd,
    sortOrder,
    undefined,
    inclusive,
    transactionID,
  );
  const filteredCollection: Array<Document> = new Array<Document>();
  let index = 0;
  while (!cursor.isDoneTraversing(transactionID) && index < amount) {
    const currentDoc = (await cursor.retrieveDocument(transactionID)) as Document;
    filteredCollection.push(currentDoc);
    await cursor.advanceCursor(transactionID);
    index++;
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
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Collection> {
  const BTreeData1 = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName1);
  const BTreeData2 = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName2);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData1.metadata.permissionFlags, false);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData2.metadata.permissionFlags, false);
  const joinedCollection: Collection = {
    name: collectionName1 + ' join ' + collectionName2,
    documents: new Set<Document>(),
  };

  const collection1 = await db.getCollection(collectionName1, transactionID);
  const collection2 = await db.getCollection(collectionName2, transactionID);
  if (collection1 !== undefined && collection2 !== undefined) {
    for (const doc1 of collection1.documents) {
      for (const doc2 of collection2.documents) {
        const joinedDoc = joinDocumentsOn(doc1, doc2, collectionName1, collectionName2, fieldNames);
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
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Collection> {
  const BTreeData1 = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName1);
  const BTreeData2 = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName2);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData1.metadata.permissionFlags, false);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData2.metadata.permissionFlags, false);
  const btreeKey: FieldBTreeKey = { value: false, id: false };
  const cursor1 = await db.createCursor(
    collectionName1,
    travFieldName1,
    btreeKey,
    undefined,
    true,
    undefined,
    true,
    transactionID,
  );
  const cursor2 = await db.createCursor(
    collectionName2,
    travFieldName2,
    btreeKey,
    undefined,
    true,
    undefined,
    true,
    transactionID,
  );
  const allFieldNameMap: Map<string, string> = new Map(otherFieldNameMap);
  allFieldNameMap.set(travFieldName2, travFieldName1);

  const joinedCollection: Collection = {
    name: collectionName1 + ' join ' + collectionName2,
    documents: new Set<Document>(),
  };

  let currentDoc1: Document | undefined = await cursor1.retrieveDocument(transactionID);
  let currentDoc2: Document | undefined = await cursor2.retrieveDocument(transactionID);
  let currentValue1: Value = getValueOfField(currentDoc1 as Document, travFieldName1) as Value;
  let currentValue2: Value = getValueOfField(currentDoc2 as Document, travFieldName2) as Value;

  while (!(cursor1.isDoneTraversing(transactionID) || cursor2.isDoneTraversing(transactionID))) {
    const compare: number = compareValues(currentValue1, currentValue2);
    if (compare < 0) {
      // First value is smaller, advance first cursor
      await cursor1.advanceCursor(transactionID);
      currentDoc1 = await cursor1.retrieveDocument(transactionID);
      if (currentDoc1 !== undefined) {
        currentValue1 = getValueOfField(currentDoc1, travFieldName1) as Value;
      }
    } else if (compare > 0) {
      // Second value is smaller, advance second cursor
      await cursor2.advanceCursor(transactionID);
      currentDoc2 = await cursor2.retrieveDocument(transactionID);
      if (currentDoc2 !== undefined) {
        currentValue2 = getValueOfField(currentDoc2, travFieldName2) as Value;
      }
    } else {
      const compValue = currentValue1;
      const equalDocuments1 = new Array<Document>();
      const equalDocuments2 = new Array<Document>();

      while (currentValue1 === compValue && !cursor1.isDoneTraversing(transactionID)) {
        equalDocuments1.push(currentDoc1!);
        await cursor1.advanceCursor(transactionID);
        currentDoc1 = await cursor1.retrieveDocument(transactionID);
        if (currentDoc1 !== undefined) {
          currentValue1 = getValueOfField(currentDoc1, travFieldName1) as Value;
        }
      }

      while (currentValue2 === compValue && !cursor2.isDoneTraversing(transactionID)) {
        equalDocuments2.push(currentDoc2!);
        await cursor2.advanceCursor(transactionID);
        currentDoc2 = await cursor2.retrieveDocument(transactionID);
        if (currentDoc2 !== undefined) {
          currentValue2 = getValueOfField(currentDoc2, travFieldName2) as Value;
        }
      }

      for (const doc1 of equalDocuments1) {
        for (const doc2 of equalDocuments2) {
          if (documentValuesMatching(doc2, doc1, otherFieldNameMap)) {
            joinedCollection.documents.add(
              joinDocumentsOn(doc1, doc2, collectionName1, collectionName2, allFieldNameMap),
            );
          }
        }
      }
    }
  }
  return joinedCollection;
}

/**
 * Perform a joining operation on two collections, combining documents which match on a given traversable fieldname-pair
 * and returning these as a new collection, removing the original field of collection2. For any matching field
 * names which are not joined upon, one gets changed to ensure field names remain unique. This function returns a page
 * of the joined collection starting from the starting values and ids given to it.
 * @param db The database in which to perform the join operation
 * @param collectionName1 The name of the first collection for the join operation, which keeps all field names
 * @param collectionName2 The name of the second collection for the join operation, which loses all joined upon
 * field names and for which any other duplicate field names get renamed in the output
 * @param travFieldName1 The name of the traversable field of collection1 on which to perform the join operation
 * @param travFieldName2 The name of the traversable field of collection2 on which to perform the join operation
 * @param startId1 first id of collection1 in the page
 * @param startValue1 first value of the collection1 in the page
 * @param startId2 first id of collection2 in the page
 * @param startValue2 first value of collection2 in the page
 * @param amount the amount of docs in the page
 * @param inclusive true = include the start documents, false = exclude them
 * @param otherFieldNameMap A map of (non-)traversable fieldnames of !collection2 onto fieldnames of collection1! representing
 * all pairs of fields by which to join the two collections NOT including the traversable field names given by
 * travFieldName1 and travFieldName2
 * @returns The joined collection with name "collectionName1 join collectionName2"
 */
export async function joinOnTraversablesPaginated(
  db: Database,
  collectionName1: string,
  collectionName2: string,
  travFieldName1: string,
  travFieldName2: string,
  startId1: Value,
  startValue1: Value,
  startId2: Value,
  startValue2: Value,
  amount: number,
  inclusive: boolean,
  sortOrder: boolean,
  transactionID: number | undefined,
  otherFieldNameMap: Map<string, string>,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData1 = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName1);
  const BTreeData2 = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName2);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData1.metadata.permissionFlags, false);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData2.metadata.permissionFlags, false);
  let btreeKey1: FieldBTreeKey;
  let btreeKey2: FieldBTreeKey;
  if (sortOrder) {
    btreeKey1 = { value: startValue1, id: startId1 };
    btreeKey2 = { value: startValue2, id: false };
  } else {
    btreeKey1 = { value: startValue1, id: startId1 };
    btreeKey2 = { value: startValue2, id: '\uFFFF' };
  }

  let cursor1: Cursor;
  let cursor2: Cursor;

  if (sortOrder) {
    cursor1 = await db.createCursor(
      collectionName1,
      travFieldName1,
      btreeKey1,
      undefined,
      sortOrder,
      undefined,
      true,
      transactionID,
    );
    cursor2 = await db.createCursor(
      collectionName2,
      travFieldName2,
      btreeKey2,
      undefined,
      sortOrder,
      undefined,
      inclusive,
      transactionID,
    );
  } else {
    cursor1 = await db.createCursor(
      collectionName1,
      travFieldName1,
      btreeKey1,
      undefined,
      sortOrder,
      undefined,
      true,
      transactionID,
    );
    cursor2 = await db.createCursor(
      collectionName2,
      travFieldName2,
      btreeKey2,
      undefined,
      sortOrder,
      undefined,
      inclusive,
      transactionID,
    );
  }
  const allFieldNameMap: Map<string, string> = new Map();

  allFieldNameMap.set(travFieldName2, travFieldName1);

  const output = new Array<Document>();

  let currentDoc1: Document | undefined = await cursor1.retrieveDocument(transactionID);
  let currentDoc2: Document | undefined = await cursor2.retrieveDocument(transactionID);
  if (currentDoc1 === undefined || currentDoc2 === undefined) {
    return [];
  }
  let currentValue1: Value = getValueOfField(currentDoc1, travFieldName1) as Value;
  let currentValue2: Value = getValueOfField(currentDoc2, travFieldName2) as Value;

  let amntDocsJoined = 0;
  while (
    !(cursor1.isDoneTraversing(transactionID) || cursor2.isDoneTraversing(transactionID)) &&
    amntDocsJoined < amount
  ) {
    let compare: number;
    if (sortOrder) {
      compare = compareValues(currentValue1, currentValue2);
    } else {
      compare = compareValues(currentValue2, currentValue1);
    }
    if (compare < 0) {
      // First value is smaller, advance first cursor
      await cursor1.advanceCursor(transactionID);
      currentDoc1 = await cursor1.retrieveDocument(transactionID);
      if (currentDoc1 !== undefined) {
        currentValue1 = getValueOfField(currentDoc1, travFieldName1) as Value;
      }
    } else if (compare > 0) {
      // Second value is smaller, advance second cursor
      await cursor2.advanceCursor(transactionID);
      currentDoc2 = await cursor2.retrieveDocument(transactionID);
      if (currentDoc2 !== undefined) {
        currentValue2 = getValueOfField(currentDoc2, travFieldName2) as Value;
      }
    } else {
      let amntDocsJoined1 = 0;
      let amntDocsJoined2 = 0;
      const compValue = currentValue1;
      const equalDocuments1 = new Array<Document>();
      const equalDocuments2 = new Array<Document>();

      while (currentValue1 === compValue && !cursor1.isDoneTraversing(transactionID) && amntDocsJoined1 <= amount) {
        amntDocsJoined1++;
        equalDocuments1.push(currentDoc1!);
        await cursor1.advanceCursor(transactionID);
        currentDoc1 = await cursor1.retrieveDocument(transactionID);
        if (currentDoc1 !== undefined) {
          currentValue1 = getValueOfField(currentDoc1, travFieldName1) as Value;
        }
      }

      while (currentValue2 === compValue && !cursor2.isDoneTraversing(transactionID) && amntDocsJoined2 < amount) {
        amntDocsJoined2++;
        equalDocuments2.push(currentDoc2!);
        await cursor2.advanceCursor(transactionID);
        currentDoc2 = await cursor2.retrieveDocument(transactionID);
        if (currentDoc2 !== undefined) {
          currentValue2 = getValueOfField(currentDoc2, travFieldName2) as Value;
        }
      }

      for (const doc1 of equalDocuments1) {
        const id1 = doc1.get('id');
        if (amntDocsJoined >= amount) break;
        for (const doc2 of equalDocuments2) {
          if (amntDocsJoined >= amount) break;
          const id2 = doc2.get('id');
          if (
            sortOrder &&
            id1 !== undefined &&
            id2 !== undefined &&
            compareValues(id2, startId2) < 0 &&
            compareValues(id1, startId1) === 0
          )
            continue;
          else if (
            !sortOrder &&
            id1 !== undefined &&
            id2 !== undefined &&
            compareValues(id2, startId2) > 0 &&
            compareValues(id1, startId1) === 0
          )
            continue;
          else if (
            id1 !== undefined &&
            id2 !== undefined &&
            !inclusive &&
            compareValues(id2, startId2) === 0 &&
            compareValues(id1, startId1) === 0
          )
            continue;
          if (documentValuesMatching(doc2, doc1, otherFieldNameMap)) {
            const temp: Document = new Map<string, Value>();
            const value = doc1.get(travFieldName1);
            if (id1 !== undefined && id2 !== undefined && value !== undefined) {
              temp.set('id1', id1);
              temp.set('id2', id2);
              if (travFieldName1 !== 'id' && travFieldName2 !== 'id') temp.set(`${travFieldName1}_`, value);
            }
            for (const nameValuePair of doc1) {
              if (nameValuePair[0] === 'id' || nameValuePair[0] === travFieldName1) continue;
              temp.set(`${nameValuePair[0]}1`, nameValuePair[1]);
            }
            for (const nameValuePair of doc2) {
              if (nameValuePair[0] === 'id' || nameValuePair[0] === travFieldName2) continue;
              temp.set(`${nameValuePair[0]}2`, nameValuePair[1]);
            }
            output.push(temp);
            amntDocsJoined++;
          }
        }
      }
    }
  }
  return output;
}

/**
 * Group together all documents in a collection with the same value for a given traversable field, and calculate
 * the MIN, MAX, COUNT or SUM for another field for each group
 * @param db The database in which to perform the grouping
 * @param collectionName The name of the collection on which to perform the grouping
 * @param groupFieldName The name of the traversable field by which documents will be grouped together
 * @param operateFieldName The name of the field on which the operation will be applied to calculate a value for each group
 * @param operation The name of the operation which will be applied on the operateField of each group. Options:
 * "MAX": determine the largest number, ignoring strings and bools
 * "MIN": determine the smallest number, ignoring strings and bools
 * "COUNT: determine the amount of documents for which the operateField has a value
 * "SUM": determine the sum of all numbers, ignoring strings and bools
 * @returns An array of documents representing the different groups, id is set to the group's value, and a second field contains the operation result
 */
export async function groupOnTraversable(
  db: Database,
  collectionName: string,
  groupFieldName: string,
  operateFieldName: string,
  operation: Operation,
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);

  const btreeKey: FieldBTreeKey = { value: false, id: false };
  const cursor = await db.createCursor(
    collectionName,
    groupFieldName,
    btreeKey,
    undefined,
    true,
    undefined,
    true,
    transactionID,
  );
  const groupedCollection: Array<Document> = new Array<Document>();

  let groupingValue: Value | undefined = undefined;
  let operationResult: number | undefined = undefined;
  while (!cursor.isDoneTraversing(transactionID)) {
    const currentDoc: Document = (await cursor.retrieveDocument(transactionID)) as Document;
    const currentGroup: Value = getValueOfField(currentDoc, groupFieldName) as Value;
    const currentValue: Value | undefined = getValueOfField(currentDoc, operateFieldName);
    if (groupingValue === undefined) {
      groupingValue = currentGroup;
    } else if (currentGroup !== groupingValue) {
      if (operationResult !== undefined) {
        groupedCollection.push(
          new Map<string, Value>([
            ['id', groupingValue],
            [operation, operationResult],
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

    await cursor.advanceCursor(transactionID);
  }

  if (operationResult !== undefined && groupingValue !== undefined) {
    groupedCollection.push(
      new Map<string, Value>([
        ['id', groupingValue],
        [operation, operationResult],
      ]),
    );
  }

  return groupedCollection;
}

/**
 * Group together all documents in a collection with the same value for a given non-traversable field, and calculate
 * the MIN, MAX, COUNT or SUM for another field for each group
 * @param db The database in which to perform the grouping
 * @param collectionName The name of the collection on which to perform the grouping
 * @param groupFieldName The name of the non-traversable field by which documents will be grouped together
 * @param operateFieldName The name of the field on which the operation will be applied to calculate a value for each group
 * @param operation The name of the operation which will be applied on the operateField of each group. Options:
 * "MAX": determine the largest number, ignoring strings and bools
 * "MIN": determine the smallest number, ignoring strings and bools
 * "COUNT: determine the amount of documents for which the operateField has a value
 * "SUM": determine the sum of all numbers, ignoring strings and bools
 * @returns An array of documents representing the different groups, id is set to the group's value, and a second field contains the operation result
 */
export async function groupOnNonTraversable(
  db: Database,
  collectionName: string,
  groupFieldName: string,
  operateFieldName: string,
  operation: Operation,
  transactionID: number | undefined,
  userAuth?: userAuth,
): Promise<Array<Document>> {
  const BTreeData = await db.getDocumentBTreeRootAndIndexBTreeRoot(collectionName);
  db.checkPermission(userAuth, DATA_PROCESSING_PERMISSION, BTreeData.metadata.permissionFlags, false);
  const groupMap: Map<Value, number> = new Map<Value, number>();
  const coll: Collection = (await db.getCollection(collectionName, transactionID)) as Collection;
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
      new Map<string, Value>([
        ['id', keyValue[0]],
        [operation, keyValue[1]],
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
 * @param fieldNamesClone A map of fieldnames of sourceDoc onto targetDoc, representing
 * all pairs of fields by which to join the two documents
 * @returns The joined document of targetDocInput and sourceDocInput
 */
export function joinDocumentsOn(
  targetDocInput: Document,
  sourceDocInput: Document,
  targetCollName: string,
  sourceCollName: string,
  fieldNames: Map<string, string>,
): Document {
  const targetDoc = deepCloneDocument(targetDocInput);
  const sourceDoc = deepCloneDocument(sourceDocInput);
  const resultDoc = new Map<string, Value>();
  for (const fieldPair of fieldNames) {
    // Check if field names exist in documents and are equal, else join is empty
    const sourceValue = sourceDoc.get(fieldPair[0]);
    const targetValue = targetDoc.get(fieldPair[1]);
    if (sourceValue === undefined || targetValue === undefined || sourceValue !== targetValue) {
      return new Map<string, Value>();
    } else {
      let newFieldName: string = fieldPair[0];
      if (fieldPair[0] === 'id' && fieldPair[1] === 'id') {
        newFieldName = 'id';
      } else if (fieldPair[0] !== fieldPair[1]) {
        newFieldName = fieldPair[1] + '/' + fieldPair[0];
      }
      resultDoc.set(newFieldName, sourceValue);
      sourceDoc.delete(fieldPair[0]);
      targetDoc.delete(fieldPair[1]);
    }
  }
  if (sourceDoc.has('id') && targetDoc.has('id')) {
    const idVal1 = targetDoc.get('id') as Value;
    const idVal2 = sourceDoc.get('id') as Value;
    const concatID = idVal1.toString() + ' - ' + idVal2.toString();
    targetDoc.delete('id');
    sourceDoc.delete('id');
    targetDoc.set('id', concatID);
  }
  for (const targetField of targetDoc) {
    let resultEntryFieldName = targetField[0];
    if (sourceDoc.has(targetField[0])) {
      let newSourceFieldName = sourceCollName + '-' + targetField[0];
      let newTargetFieldName = targetCollName + '-' + targetField[0];
      while (sourceDoc.has(newSourceFieldName)) {
        newSourceFieldName += '_2';
        newTargetFieldName += '_2';
      }
      sourceDoc.set(newSourceFieldName, sourceDoc.get(targetField[0]) as Value);
      sourceDoc.delete(targetField[0]);
      resultEntryFieldName = newTargetFieldName;
    } else {
      while (resultDoc.has(resultEntryFieldName)) {
        resultEntryFieldName = targetCollName + '-' + resultEntryFieldName;
      }
    }
    resultDoc.set(resultEntryFieldName, targetField[1]);
  }
  for (const sourceField of sourceDoc) {
    let resultEntryFieldName = sourceField[0];
    while (resultDoc.has(resultEntryFieldName)) {
      resultEntryFieldName = sourceCollName + '-' + resultEntryFieldName;
    }
    resultDoc.set(resultEntryFieldName, sourceField[1]);
  }

  return resultDoc;
}

/**
 * Return true if a Document contains the given fieldName
 */
function documentContainsFieldName(doc: Document, fieldName: string): boolean {
  return doc.has(fieldName);
}

/**
 * Returns the set of all field names present in a given collection
 */
export async function getCollectionFieldNames(
  db: Database,
  collectionName: string,
  transactionID: number | undefined,
): Promise<Set<string>> {
  const coll: Collection = (await db.getCollection(collectionName, transactionID)) as Collection;
  const fieldNames = new Set<string>();
  for (const doc of coll.documents) {
    for (const key of doc.keys()) {
      fieldNames.add(key);
    }
  }
  return fieldNames;
}

/**
 * Returns the set of all field names which would be obtained after performing a join operation between the given collections
 */
export async function getJoinFieldNames(
  db: Database,
  targetCollectionName: string,
  sourceCollectionName: string,
  fieldNames: Map<string, string>,
  transactionID: number | undefined,
): Promise<Set<string>> {
  const targetFieldNames = await getCollectionFieldNames(db, targetCollectionName, transactionID);
  const sourceFieldNames = await getCollectionFieldNames(db, sourceCollectionName, transactionID);
  const resultFieldNames = new Set<string>();

  for (const fieldPair of fieldNames) {
    let newFieldName: string = fieldPair[0];
    if (fieldPair[0] === 'id' && fieldPair[1] === 'id') {
      newFieldName = 'id';
    } else if (fieldPair[0] !== fieldPair[1]) {
      newFieldName = fieldPair[1] + '/' + fieldPair[0];
    }
    resultFieldNames.add(newFieldName);
    sourceFieldNames.delete(fieldPair[0]);
    targetFieldNames.delete(fieldPair[1]);
  }
  if (targetFieldNames.has('id') && sourceFieldNames.has('id')) {
    resultFieldNames.add('id');
    sourceFieldNames.delete('id');
    targetFieldNames.delete('id');
  }
  for (const targetName of targetFieldNames) {
    let resultEntryFieldName = targetName;
    if (sourceFieldNames.has(targetName)) {
      let newSourceFieldName = sourceCollectionName + '-' + targetName;
      let newTargetFieldName = targetCollectionName + '-' + targetName;
      while (sourceFieldNames.has(newSourceFieldName)) {
        newSourceFieldName += '_2';
        newTargetFieldName += '_2';
      }
      sourceFieldNames.delete(targetName);
      sourceFieldNames.add(newSourceFieldName);
      resultEntryFieldName = newTargetFieldName;
    } else {
      while (resultFieldNames.has(resultEntryFieldName)) {
        resultEntryFieldName = targetCollectionName + '-' + resultEntryFieldName;
      }
    }
    resultFieldNames.add(resultEntryFieldName);
  }
  for (const sourceName of sourceFieldNames) {
    let resultEntryFieldName = sourceName;
    while (resultFieldNames.has(resultEntryFieldName)) {
      resultEntryFieldName = sourceCollectionName + '-' + resultEntryFieldName;
    }
    resultFieldNames.add(resultEntryFieldName);
  }

  return resultFieldNames;
}

/**
 * Compares two Value objects, where string > number > bool, strings are compared
 * alphabetically, numbers in size, and true > false. Outputs a positive number
 * if v1 > v2, a negative number if v1 < v2, and 0 if v1 === v2
 */
export function compareValues(v1: Value, v2: Value | Buffer): number {
  if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
  else if (typeof v1 === 'number')
    return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : Buffer.isBuffer(v2) ? 1 : v1 - v2;
  else return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
}

/**
 * Returns the value linked to the given fieldname inside a document, or undefined
 * if the document doesn't contain this field
 */
export function getValueOfField(doc: Document, fieldName: string): Value | undefined {
  return doc.get(fieldName) ?? undefined;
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
  const cloneDocument: Document = new Map<string, Value>();
  for (const nameValuePair of document) {
    cloneDocument.set(nameValuePair[0], nameValuePair[1]);
  }
  return cloneDocument;
}

/**
 * Creates a clone of a Field object
 */
export function cloneField(field: Field): Field {
  return { name: field.name, value: field.value };
}
