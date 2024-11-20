// @author Mats Vanhamel
// @date 2024-11-20

import { type Document, type Collection, type Field } from './simpledbms.mjs';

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
