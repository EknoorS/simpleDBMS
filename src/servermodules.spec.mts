// @author Mats Vanhamel
// @date 2024-11-18

import { it, expect, describe } from 'vitest';
import * as servermodules from './servermodules.mjs';
import { type Collection, type Document, type Field } from './simpledbms.mjs';

describe('test server functionalities', () => {
  const document1: Document = new Set([
    { name: 'id', value: 'Paris' },
    { name: 'Population', value: 1000000 },
    { name: 'Is_capital', value: true },
  ]);
  const document2: Document = new Set([
    { name: 'id', value: 'New-York' },
    { name: 'Population', value: 1896187 },
    { name: 'Is_capital', value: false },
    { name: 'Park', value: 'Central Park' },
  ]);
  const collection: Collection = { name: 'Cities', documents: new Set<Document>([document1, document2]) };

  it('grouping', () => {
    const groupedCollection: Collection = servermodules.groupBy(collection, 'Park');

    expect(groupedCollection.name).toBe('Cities');
    expect(groupedCollection.documents).toHaveLength(1);
    expect(collectionContainsDocument(groupedCollection, document2)).toBeTruthy();
  });

  it('projecting', () => {
    const projectedCollection1: Collection = servermodules.project(collection, new Set<string>(['Population']));

    expect(projectedCollection1.name).toBe('Cities');
    expect(projectedCollection1.documents).toHaveLength(2);

    expect(
      collectionContainsDocument(projectedCollection1, new Set([{ name: 'Population', value: 1896187 }])),
    ).toBeTruthy();
    expect(
      collectionContainsDocument(projectedCollection1, new Set([{ name: 'Population', value: 1000000 }])),
    ).toBeTruthy();

    const projectedCollection2: Collection = servermodules.project(
      collection,
      new Set<string>(['id', 'Population', 'Park']),
    );

    expect(projectedCollection2.name).toBe('Cities');
    expect(projectedCollection2.documents).toHaveLength(2);

    expect(
      collectionContainsDocument(
        projectedCollection2,
        new Set([
          { name: 'id', value: 'Paris' },
          { name: 'Population', value: 1000000 },
        ]),
      ),
    ).toBeTruthy();
    expect(
      collectionContainsDocument(
        projectedCollection2,
        new Set([
          { name: 'id', value: 'New-York' },
          { name: 'Population', value: 1896187 },
          { name: 'Park', value: 'Central Park' },
        ]),
      ),
    ).toBeTruthy();
  });

  it('helper functions', () => {
    expect(fieldsEqual({ name: 'size', value: 300 }, { value: 300, name: 'size' })).toBeTruthy();
    expect(fieldsEqual({ name: 'size', value: 300 }, { value: 290, name: 'size' })).toBeFalsy();
    expect(fieldsEqual({ name: 'size', value: 300 }, { value: 300, name: 'length' })).toBeFalsy();

    const doc1 = new Set([
      { name: 'id', value: 'Paris' },
      { name: 'Population', value: 123456 },
      { name: 'Is_capital', value: true },
    ]);
    const doc2 = new Set([
      { name: 'id', value: 'Paris' }, // Not equal to doc1, different value
      { name: 'Population', value: 123456 },
      { name: 'Is_capital', value: false },
    ]);
    const doc3 = new Set([
      // Not equal to doc1, extra field
      { name: 'id', value: 'Paris' },
      { name: 'Population', value: 123456 },
      { name: 'Is_capital', value: true },
      { name: 'River', value: 'Seine' },
    ]);
    const doc4 = new Set([
      // Equal to doc1
      { name: 'Population', value: 123456 },
      { name: 'Is_capital', value: true },
      { name: 'id', value: 'Paris' },
    ]);

    expect(documentsEqual(doc1, doc2)).toBeFalsy();
    expect(documentsEqual(doc1, doc3)).toBeFalsy();
    expect(documentsEqual(doc1, doc4)).toBeTruthy();

    const coll: Collection = { name: 'Cities', documents: new Set<Document>([doc1, doc2]) };

    expect(collectionContainsDocument(coll, doc4)).toBeTruthy();
    expect(collectionContainsDocument(coll, doc3)).toBeFalsy();
  });
});

function fieldsEqual(field1: Field, field2: Field): boolean {
  return field1.name === field2.name && field1.value === field2.value;
}

function documentsEqual(document1: Document, document2: Document): boolean {
  if (document1.size !== document2.size) {
    return false;
  }
  for (const field1 of document1) {
    let hasField: boolean = false;
    for (const field2 of document2) {
      if (fieldsEqual(field1, field2)) {
        hasField = true;
      }
    }
    if (!hasField) {
      return false;
    }
  }
  return true;
}

function collectionContainsDocument(collection: Collection, document: Document): boolean {
  for (const doc of collection.documents) {
    if (documentsEqual(doc, document)) {
      return true;
    }
  }
  return false;
}
