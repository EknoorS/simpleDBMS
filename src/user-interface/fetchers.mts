// @author Arnaud Vauterin, Rik Robben
// @date 2024-12-8

import type { Field, Value } from '../simpledbms.mjs';
import { AlertUser } from './html-populators.mjs';
import type { serverResponse } from '../server.mjs';

type ApiResponse = {
  message: string;
};
export type NextIteratorResponse = {
  message: string;
  document: Array<Field>;
};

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
    const error = (await response.json()) as Error;
    console.log(error);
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
  return fetchToType<Array<string>>('/api/collection-names');
}

/**
 * This function fetches the documents of a collection
 * from the daemon.
 *
 * @param colName the name of the collection to get the documents from
 * @returns the documents of the collection
 */
export async function fetchDocumentsFromCollection(colName: string): Promise<Array<Array<Field>> | void> {
  return fetchToType<Array<Array<Field>>>(`/api/collection/${colName}`);
}

/**
 * This function fetches the names of the collections
 * of the database from the daemion, after asking to
 * add a new collection to the daemon.
 *
 * @param colName the name of the new collection
 * @returns the names of the collections
 */
export async function fetchCollectionNamesAfterAddingCollection(colName: string): Promise<Array<string> | void> {
  return fetchToType<Array<string>>(`/api/new-collection/${colName}`);
}

/**
 * This fucntion asks the daemon to delete a collection.
 *
 * @param collectionName the name of the collection which
 * we want to delete
 */
export async function fetchDeleteCollection(collectionName: string): Promise<void> {
  const result = await fetchToType<ApiResponse>(`api/delete-collection/${collectionName}`, {
    method: 'delete',
  });
  AlertUser('Message', result!.message);
}

/**
 * This function asks the daemon to add a document to a collection
 *
 * @param documentId the id field of the new document
 * @param collectionName the name of the collection
 * where we want to add the document
 * @returns the document added to the collection
 */
export async function fetchAddDocument(documentId: Field, collectionName: string): Promise<Array<Field> | void> {
  return fetchToType<Array<Field>>(`api/insert/${collectionName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId]),
  });
}

/**
 * This functions asks the daemon to delete a document
 * out of a collection.
 *
 * @param documentId the Id value of the document
 * @param collectionName the name of the collection in
 * which the document lives
 */
export async function fetchDeleteDocument(documentId: Value, collectionName: string): Promise<void> {
  const result = await fetchToType<ApiResponse>('api/delete-documents', {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName]),
  });
  AlertUser('Message', result!.message);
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
): Promise<void> {
  await fetchToType<ApiResponse>('/api/add-field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue]),
  });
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
): Promise<void> {
  await fetchToType<ApiResponse>('/api/mutate-field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue]),
  });
}

/**
 * This function asks the daemon to delete a field from a document.
 *
 * @param documentId the id value of the document
 * @param collectionName the collection the document lives in
 * @param fieldName the name of the to be deleted field
 */
export async function fetchDeleteField(documentId: Value, collectionName: string, fieldName: string): Promise<void> {
  await fetchToType<string>('api/delete-field', {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName]),
  });
}

/**
 * This function asks the daemon to commit the changes
 * made in the database.
 * If a crash occurs before a commit, all uncommited
 * changes are lost.
 */
export async function fetchCommit(): Promise<void> {
  const result = await fetchToType<ApiResponse>('api/commit');
  AlertUser('Message', result!.message);
}

export async function fetchStartIterator(
  colName: string,
  startValue: Value,
  fieldName: string,
  sortOrder: boolean,
): Promise<Array<Field> | void> {
  const result = await fetchToType<serverResponse>('/api/traverse/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collectionName: colName,
      fieldName: fieldName,
      startValue: startValue,
      sortOrder: sortOrder,
    }),
  });
  if (result) {
    if (result.succesfull && result.result) {
      return result.result[0];
    } else {
      AlertUser('Message', result.message);
    }
  }
}

export async function fetchNextIterator(): Promise<Array<Field> | string | void> {
  const response = await fetchToType<NextIteratorResponse>('api/traverse/next');
  if (response) {
    if (response.message === 'There is a next') {
      return response.document;
    } else {
      return response.message;
    }
  } else {
    return response;
  }
}

export async function fetchSort(
  colName: string,
  fieldName: string,
  sortOrder: boolean,
): Promise<Array<Array<Field>> | void> {
  const result = await fetchToType<serverResponse>('/api/sort', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collectionName: colName,
      fieldName: fieldName,
      ascending: sortOrder,
    }),
  });
  if (result) {
    if (result.succesfull) {
      return result.result;
    }
  }
}

export async function fetchFilter(
  colName: string,
  fieldName: string,
  startValue: Value,
  endValue: Value,
): Promise<Array<Array<Field>> | void> {
  const result = await fetchToType<serverResponse>('/api/filter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collectionName: colName,
      fieldName: fieldName,
      startValue: startValue,
      endValue: endValue,
    }),
  });
  if (result) {
    if (result.succesfull) {
      return result.result;
    }
  }
}

export async function fetchJoin(
  colName1: string,
  colName2: string,
  fieldName1: Value,
  fieldName2: Value,
): Promise<Array<Array<Field>> | void> {
  const result = await fetchToType<serverResponse>('/api/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collectionName1: colName1,
      collectionName2: colName2,
      fieldNames: [fieldName1, fieldName2],
    }),
  });
  if (result) {
    if (result.succesfull) {
      return result.result;
    }
  }
}
