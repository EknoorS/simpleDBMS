// @author Mats Vanhamel
// @date 2024-11-18

import { it, expect, describe } from 'vitest';
import * as servermodules from './servermodules.mjs';
import { Database, type Value, type Field, type Document, type Collection } from './mockdbms.mjs';

describe('grouping', () => {
  it('getCollectionNames', async () => {
    const newDocument1: Document = new Set([
      { name: 'id', value: 'Paris' },
      { name: 'Population', value: 1000000 },
      { name: 'Is_capital', value: true },
    ]);
    await servermodules.insertDocument(newDocument1, 'Cities');

    const collectionNames = await servermodules.getCollectionNames();
    expect(collectionNames).toContain('Cities');

    const newDocument2: Document = new Set([
      { name: 'id', value: 'New-York' },
      { name: 'Population', value: 1896187 },
      { name: 'Is_capital', value: false },
      { name: 'Park', value: 'Central Park' },
    ]);
    await servermodules.insertDocument(newDocument2, 'Cities');

    const groupedDocuments = await servermodules.groupBy('Cities', 'Park');
    expect(groupedDocuments).toHaveLength(1);
    expect(groupedDocuments).toContain(newDocument2);
  });
});
