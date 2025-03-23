/* c8 ignore start browser */
// @author Arnaud Vauterin, Rik Robben, Ward Van Nuffelen
// @date 2024-3-13

import type { Field, Value } from '../simpledbms.mjs';
import { AlertUser } from './html-populators.mjs';
import type {
  Operator,
  traverseNextResponse,
  traverseRequest,
  traverseStartResponse,
  sortRequest,
  serverResponse,
  filterRequest,
  joinRequest,
  groupRequest,
  collectionResponse,
  collectionsNamesResponse,
  commitResponse,
  insertResponse,
  addFieldResponse,
  deleteCollectionResponse,
  deleteDocuementResponse,
  deleteFieldResponse,
  mutateFieldResponse,
  newCollectionResponse,
  errorResponse,
  deleteFieldRequest,
  addFieldRequest,
  mutateFieldRequest,
  deleteDocumentRequest,
  renameCollectionRequest,
  renameCollectionResponse,
  searchRequest,
  createCollectionRequest,
  startTransactionResponse,
  startTransactionRequest,
  searchRequest,
} from '../servermodules/server-request-responses.mjs';

/**
 * Casts response of fetch to a given endpoint to a given type and returns
 *
 * @param endpoint The endpoint to which a fetch is made
 * @param init Init argument to pass to fetch
 * @returns The result as the given Type or void if an error occured
 */
async function fetchToType<Type>(endpoint: string, init?: RequestInit): Promise<Type | void> {
  const response = await fetch(endpoint, init);
  if (!response.ok) {
    const error = (await response.json()) as errorResponse;
    AlertUser('Error', error.message, () => {
      window.location.reload();
    });
    return;
  }
  const result = (await response.json()) as Type;
  return result;
}

/**
 * This function fetches the names of the collections
 * of the database from the daemon.
 *
 * @returns the names of the collections
 */
export async function fetchCollectionNames(): Promise<string[] | void> {
  const result = await fetchToType<collectionsNamesResponse>(`/api/collection-names`);
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function fetches the names of the collections of which the transaction has access to
 * of the database from the daemon.
 *
 * @returns the names of the collections
 */
export async function fetchCollectionAccess(transactionID: number): Promise<string[] | void> {
  const result = await fetchToType<collectionsNamesResponse>(`/api/collection-access/${transactionID}`);
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function fetches the documents of a collection
 * from the daemon.
 *
 * @param colName the name of the collection to get the documents from
 * @returns the documents of the collection
 */
export async function fetchDocumentsFromCollection(
  colName: string,
  transactionID: number | undefined,
): Promise<Array<Array<Field>> | void> {
  const result = await fetchToType<collectionResponse>(`/api/collection/${transactionID}/${colName}`);
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function fetches the names of the collections
 * of the database from the daemion, after asking to
 * add a new collection to the daemon.
 *
 * @param colName the name of the new collection
 * @returns the names of the collections
 */
export async function fetchCollectionNamesAfterAddingCollection(
  colName: string,
  transactionID: number | undefined,
): Promise<Array<string> | void> {
  const result = await fetchToType<newCollectionResponse>(`/api/new-collection/${transactionID}/${colName}`);

  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function fetches the names of the collections of which the transaction has access to
 * of the database from the daemion, after asking to
 * add a new collection to the daemon.
 *
 * @param colName the name of the new collection
 * @returns the names of the collections
 */
export async function fetchCollectionAccessAfterAddingCollection(
  colName: string,
  transactionID: number | undefined,
): Promise<Array<string> | void> {
  const result = await fetchToType<newCollectionResponse>(`/api/new-collection/${transactionID}/${colName}`);

  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This fucntion asks the daemon to delete a collection.
 *
 * @param collectionName the name of the collection which
 * we want to delete
 */
export async function fetchDeleteCollection(collectionName: string, transactionID: number | undefined): Promise<void> {
  const result = await fetchToType<deleteCollectionResponse>(
    `api/delete-collection/${transactionID}/${collectionName}`,
    {
      method: 'delete',
    },
  );
  if (result && !result.succesful) {
    AlertUser('Message', result.message);
  }
}

/**
 * This function asks the daemon to add a document to a collection
 *
 * @param documentId the new document
 * @param collectionName the name of the collection
 * where we want to add the document
 * @returns the document added to the collection
 */
export async function fetchAddDocument(
  document: Field[],
  collectionName: string,
  transactionID: number | undefined,
): Promise<Array<Field> | void> {
  const body = { fields: document } as createCollectionRequest;
  const result = await fetchToType<insertResponse>(`api/insert/${transactionID}/${collectionName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This functions asks the daemon to delete a document
 * out of a collection.
 *
 * @param documentId the Id value of the document
 * @param collectionName the name of the collection in
 * which the document lives
 */
export async function fetchDeleteDocument(
  documentId: Value,
  collectionName: string,
  transactionID: number | undefined,
): Promise<void> {
  const body = {
    documentId: documentId,
    collectionName: collectionName,
    transactionID: transactionID,
  } as deleteDocumentRequest;
  const result = await fetchToType<deleteDocuementResponse>(`api/delete-documents/${transactionID}`, {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result && !result.succesful) {
    AlertUser('Message', result.message);
  }
}

/**
 * This function asks the daemon to add a field
 * to a document in a collection.
 *
 * @param documentId the id value of a document
 * @param collectionName the name of the collection
 * @param fieldName the name of the new field
 * @param fieldValue the value of the new field
 */
export async function fetchAddField(
  documentId: Value,
  collectionName: string,
  fieldName: string,
  fieldValue: Value,
  transactionID: number | undefined,
): Promise<void> {
  const body = {
    documentId: documentId,
    collectionName: collectionName,
    fieldName: fieldName,
    fieldValue: fieldValue,
    transactionID: transactionID,
  } as addFieldRequest;
  const result = await fetchToType<addFieldResponse>(`/api/add-field/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result && !result.succesful) {
    AlertUser('Message', result.message);
  }
}

/**
 * This function asks the daemon to change the field value
 * of a document in a collection.
 *
 * @param documentId the id value of the document
 * @param collectionName the name of the collection
 * @param fieldName the name of the field
 * @param fieldValue the new value the field should have
 */
export async function fetchChangeField(
  documentId: Value,
  collectionName: string,
  fieldName: string,
  fieldValue: Value,
  transactionID: number | undefined,
): Promise<void> {
  const body = {
    documentId: documentId,
    collectionName: collectionName,
    fieldName: fieldName,
    newValue: fieldValue,
    transactionID: transactionID,
  } as mutateFieldRequest;
  const result = await fetchToType<mutateFieldResponse>(`/api/mutate-field/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result && !result.succesful) {
    AlertUser('Message', result.message);
  }
}

/**
 * This function asks the daemon to delete a field from a document.
 *
 * @param documentId the id value of the document
 * @param collectionName the collection the document lives in
 * @param fieldName the name of the to be deleted field
 */
export async function fetchDeleteField(
  documentId: Value,
  collectionName: string,
  fieldName: string,
  transactionID: number | undefined,
): Promise<void> {
  const body = {
    collectionName: collectionName,
    documentId: documentId,
    fieldName: fieldName,
    transactionID: transactionID,
  } as deleteFieldRequest;
  const result = await fetchToType<deleteFieldResponse>(`api/delete-field/${transactionID}`, {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result && !result.succesful) {
    AlertUser('Message', result.message);
  }
}

/**
 * This function asks the daemon to commit the changes
 * made in the database.
 * If a crash occurs before a commit, all uncommited
 * changes are lost.
 */
export async function fetchCommit(transactionID: number | undefined): Promise<void> {
  const result = await fetchToType<commitResponse>(`api/commit/${transactionID}`);
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      console.log('commit made');
      AlertUser('Message', result.message);
    }
  }
}

/**
 * This function asks the daemon to start an iterator over
 * all documents of a collection.
 * @param colName collection name to iterate over
 * @param startValue starting value of the field we are iterating over
 * @param fieldName field name we are iterating over
 * @param sortOrder true = sort in ascending manner, false = descending
 * @returns the first document of the iterator, or void if there are no documents
 * that can be iterated over with given inputs
 */
export async function fetchStartIterator(
  colName: string,
  startValue: Value,
  fieldName: string,
  sortOrder: boolean,
  transactionID: number | undefined,
): Promise<Array<Field> | void> {
  const body: traverseRequest = {
    collectionName: colName,
    fieldName: fieldName,
    startValue: startValue,
    sortOrder: sortOrder,
  };
  const result = await fetchToType<traverseStartResponse>(`/api/traverse/start/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else if (result.done) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function asks the daemon to get the next document of an existing iterator.
 * @returns the next document, or a string which says that there are
 * no new documents, or void if the response did not go through.
 */
export async function fetchNextIterator(transactionID: number | undefined): Promise<Array<Field> | void> {
  const result = await fetchToType<traverseNextResponse>(`api/traverse/next/${transactionID}`);
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else if (result.done) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function asks the daemon to sort the documents of
 * a collection.
 * @param colName name of the collection
 * @param fieldName name of the field to sort on
 * @param sortOrder true = sort in an ascending manner, false = descending
 * @returns the array of sorted documents, or void if the response
 * did not go through.
 */
export async function fetchSort(
  colName: string,
  fieldName: string,
  sortOrder: boolean,
  transactionID: number | undefined,
): Promise<Array<Array<Field>> | void> {
  const body: sortRequest = {
    collectionName: colName,
    fieldName: fieldName,
    ascending: sortOrder,
  };
  const result = await fetchToType<serverResponse>(`/api/sort/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function asks the daemon to filter the documents of
 * a collection.
 * @param colName name of the collection
 * @param fieldName name of the field to filter on
 * @param startValue the value the filtering should start on (inclusive)
 * @param endValue the value the filtering should en on (inclusive)
 * @returns the array of filtered documents, or void if the response
 * did not go through.
 */
export async function fetchFilter(
  colName: string,
  fieldName: string,
  startValue: Value,
  endValue: Value,
  transactionID: number | undefined,
): Promise<Array<Array<Field>> | void> {
  const body: filterRequest = {
    collectionName: colName,
    fieldName: fieldName,
    startValue: startValue,
    endValue: endValue,
  };
  const result = await fetchToType<serverResponse>(`/api/filter/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function asks the daemon to join
 * two collections.
 * @param colName1 name of first collection
 * @param colName2 name of second collection
 * @param fieldName1 name of first field to join on
 * @param fieldName2 name of second field to join on
 * @returns an array of documents which are joined, or
 * void if the response did not go through
 */
export async function fetchJoin(
  colName1: string,
  colName2: string,
  fieldName1: string,
  fieldName2: string,
  transactionID: number | undefined,
): Promise<Array<Array<Field>> | void> {
  const body: joinRequest = {
    collectionName1: colName1,
    collectionName2: colName2,
    fieldNames: [fieldName1, fieldName2],
    otherFieldNameMap: undefined,
  };
  const result = await fetchToType<serverResponse>(`/api/join/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * This function asks the daemon to join
 * two collections.
 * @param colName1 name of first collection
 * @param colName2 name of second collection
 * @param fieldName1 name of first field to join on
 * @param fieldName2 name of second field to join on
 * @returns an array of documents which are joined, or
 * void if the response did not go through
 */
export async function fetchGroup(
  colName1: string,
  groupFieldName: string,
  operatorFieldName: string,
  operator: Operator,
  transactionID: number | undefined,
): Promise<Array<Array<Field>> | void> {
  const body: groupRequest = {
    colName1: colName1,
    groupFieldName: groupFieldName,
    operatorFieldName: operatorFieldName,
    operator: operator,
  };
  const result = await fetchToType<serverResponse>(`/api/group/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

export async function fetchRenameCollection(
  oldColName: string,
  newColName: string,
  transactionID: number | undefined,
): Promise<string | void> {
  const body = { oldName: oldColName, newName: newColName } as renameCollectionRequest;
  const result = await fetchToType<renameCollectionResponse>(`/api/rename/collection/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

/**
 * Start a transaction
 * @returns the transaction ID, or void if the request didn't go through
 */
export async function fetchStartTransaction(collectionNames: Set<string>): Promise<number | void> {
  const body = { collectionNames: Array.from(collectionNames) } as startTransactionRequest;
  const result = await fetchToType<startTransactionResponse>('/api/start-transaction', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

export async function fetchSearch(
  currentCollection: string,
  query: string,
  transactionID: number | undefined,
): Promise<Array<Array<Field>> | void> {
  const body = { collectionName: currentCollection, query: query } as searchRequest;
  const result = await fetchToType<serverResponse>(`/api/search/${transactionID}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (result) {
    if (!result.succesful) {
      AlertUser('Message', result.message);
    } else {
      return result.result;
    }
  }
}

