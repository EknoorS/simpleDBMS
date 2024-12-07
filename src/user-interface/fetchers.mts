// @author Arnaud Vauterin
// @date 2024-12-2

import type { Field, Value } from '../simpledbms.mjs';

type ApiResponse = {
  message: string;
};

/**
 * This function fetches the names of the collections
 * of the database from the daemon.
 *
 * @returns the names of the collections
 */
export async function fetchCollectionNames(): Promise<string[] | void> {
  const response = await fetch('/api/collection-names');
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const collections = (await response.json()) as Array<string>;
    return collections;
  }
}

/**
 * This function fetches the documents of a collection
 * from the daemon.
 *
 * @param colName the name of the collection to get the documents from
 * @returns the documents of the collection
 */
export async function fetchDocumentsFromCollection(colName: string): Promise<Array<Array<Field>> | void> {
  const response = await fetch(`/api/collection/${colName}`);
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const documents = (await response.json()) as Array<Array<Field>>;
    return documents;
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
export async function fetchCollectionNamesAfterAddingCollection(colName: string): Promise<Array<string> | void> {
  const response = await fetch(`/api/new-collection/${colName}`);
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const collections = (await response.json()) as Array<string>;
    return collections;
  }
}

/**
 * This fucntion asks the daemon to delete a collection.
 *
 * @param collectionName the name of the collection which
 * we want to delete
 */
export async function fetchDeleteCollection(collectionName: string): Promise<void> {
  const response = await fetch(`api/delete-collection/${collectionName}`, {
    method: 'delete',
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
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
  const response = await fetch(`api/insert/${collectionName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const documents = (await response.json()) as Array<Field>;
    return documents;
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
export async function fetchDeleteDocument(documentId: Value, collectionName: string): Promise<void> {
  const response = await fetch('api/delete-documents', {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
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
): Promise<void> {
  const response = await fetch('/api/add-field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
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
): Promise<void> {
  const response = await fetch('/api/mutate-field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
}

/**
 * This function asks the daemon to delete a field from a document.
 *
 * @param documentId the id value of the document
 * @param collectionName the collection the document lives in
 * @param fieldName the name of the to be deleted field
 */
export async function fetchDeleteField(documentId: Value, collectionName: string, fieldName: string): Promise<void> {
  const response = await fetch('api/delete-field', {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const message = (await response.json()) as string;
    console.log(message);
  }
}

/**
 * This function asks the daemon to commit the changes
 * made in the database.
 * If a crash occurs before a commit, all uncommited
 * changes are lost.
 */
export async function fetchCommit(): Promise<void> {
  const response = await fetch('api/commit');
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
}
