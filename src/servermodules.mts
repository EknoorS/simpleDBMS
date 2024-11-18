import { Database, type Value, type Field, type Document, type Collection } from "./mockdbms.mjs";

const db: Database = new Database();

export async function getCollectionNames(): Promise<Set<string>> {
  return db.getCollectionNames();
}

export async function groupBy(collectionName: string, fieldName: string): Promise<Set<Document>> {
  const collection: Collection = await db.getCollection(collectionName);
  const documents: Set<Document> = collection.documents;
  const filteredDocuments: Set<Document> = new Set();
  for (const document of documents) {
    for (const field of document) {
      if (field.name === fieldName) {
        filteredDocuments.add(document);
      }
    }
  }
  return filteredDocuments;
}

export async function insertDocument(document: Document, collectionName: string): Promise<void> {
  await db.createDocument(document, collectionName);
}

