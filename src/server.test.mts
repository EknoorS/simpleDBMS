// @author Eknoor Singh
// @date 2024-12-7

import { describe, it, expect, afterAll } from 'vitest';
import fetch from 'node-fetch';
import { startServer, type traverseBody } from './server.mjs';
import { MockFile } from './file.mjs';
import type { Field } from './simpledbms.mjs';
import type { NextIteratorResponse } from './user-interface/fetchers.mjs';

type ApiResponse = {
  message: string;
  error: string;
};

// run the server on another terminal for the testfile to succeed...

const mockfile = new MockFile();

const close = await startServer(mockfile, false).catch((error) => {
  console.log('Error while trying to start server in server.test.ts: ', error);
  throw error;
});

describe('API Endpoints', () => {
  const baseUrl = 'http://localhost:3000';

  afterAll(close);
  it('should serve the homepage', async () => {
    const response = await fetch(`${baseUrl}/`);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('</html>'); // Ensure the response contains HTML
  });

  it('should create a new collection Cities', async () => {
    const collectionName = 'Cities';
    const response = await fetch(`${baseUrl}/api/new-collection/${collectionName}`);
    expect(response.status).toBe(201);
    const updatedCollectionNames = await response.json();
    expect(updatedCollectionNames).toContain(collectionName);
  });

  const cityDoc1: Array<Field> = [
    { name: 'id', value: 'Paris' },
    { name: 'Population', value: 1000000 },
    { name: 'Is_capital', value: true },
  ];

  it('should insert citydoc1 into a collection', async () => {
    const collectionName = 'Cities';

    const response = await fetch(`${baseUrl}/api/insert/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cityDoc1),
    });
    expect(response.status).toBe(200);
    const insertedDocument = await response.json();
    expect(insertedDocument).toEqual(expect.arrayContaining(cityDoc1));
  });

  const citydocfaultive = [
    { name: 'id' }, // has no value atrribute for testing purposes
    { name: 'Population', value: 1000000 },
    { name: 'Is_capital', value: true },
  ];

  it('should give error for  inserting citydocfaultive into a collection', async () => {
    const collectionName = 'Cities';

    const response = await fetch(`${baseUrl}/api/insert/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(citydocfaultive),
    });
    expect(response.status).toBe(400);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toBe('Invalid Field format');
  });


  const citydocNoId = [
    // has no id atrribute for testing purposes
    { name: 'Population', value: 1000000 },
    { name: 'Is_capital', value: true },
  ];

  it('should give error for  inserting no id into a collection', async () => {
    const collectionName = 'Cities';

    const response = await fetch(`${baseUrl}/api/insert/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(citydocNoId),
    });
    expect(response.status).toBe(400);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toBe("Please provide an id for the document");
  });




  it('should give error for  inserting into a non existing collection', async () => {
    const collectionName = 'foo';
    const response = await fetch(`${baseUrl}/api/insert/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cityDoc1),
    });
    expect(response.status).toBe(400);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toBe("Collectionname provided does not exist");
  });



  const cityDoc2: Array<Field> = [
    { name: 'id', value: 'New-York' },
    { name: 'Population', value: 1896187 },
    { name: 'Is_capital', value: false },
    { name: 'Park', value: 'Central Park' },
  ];

  it('should insert citydoc2 into a collection', async () => {
    const collectionName = 'Cities';

    const response = await fetch(`${baseUrl}/api/insert/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cityDoc2),
    });
    expect(response.status).toBe(200);
    const insertedDocument = await response.json();
    expect(insertedDocument).toEqual(expect.arrayContaining(cityDoc2));
  });

  it('should fetch all collection names', async () => {
    const response = await fetch(`${baseUrl}/api/collection-names`);
    expect(response.status).toBe(200);
    const collectionNames = await response.json();
    expect(collectionNames).toEqual(['Cities']);
  });

  it('give status 400 if collection does noet exits', async () => {
    const response = await fetch(`${baseUrl}/api/collection/foo`);
    expect(response.status).toBe(400);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toBe("Collectionname provided does not exist");
  });

  it('should fetch all documents from a collection', async () => {
    const response = await fetch(`${baseUrl}/api/collection/Cities`);
    expect(response.status).toBe(200);
    const documents = await response.json();
    expect(documents).toEqual(expect.arrayContaining([cityDoc1, cityDoc2]));
  });

  it('should create a new collection', async () => {
    const collectionName = 'TestCollection';
    const response = await fetch(`${baseUrl}/api/new-collection/${collectionName}`);
    expect(response.status).toBe(201);
    const updatedCollectionNames = await response.json();
    expect(updatedCollectionNames).toContain(collectionName);
  });

  it('should insert a document into a collection', async () => {
    const collectionName = 'TestCollection';
    const document: Array<Field> = [
      { name: 'id', value: 'TestCity' },
      { name: 'Population', value: 5000 },
    ];
    const response = await fetch(`${baseUrl}/api/insert/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(document),
    });
    expect(response.status).toBe(200);
    const insertedDocument = await response.json();
    expect(insertedDocument).toEqual(expect.arrayContaining(document));
  });

  it('should delete a field from a document', async () => {
    const response = await fetch(`${baseUrl}/api/delete-field`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(['TestCity', 'TestCollection', 'Population']),
    });
    expect(response.status).toBe(200);
    const message = await response.json();
    expect(message).toBe('Field deleted successfully');
  });

  it('should delete a document from a collection', async () => {
    const response = await fetch(`${baseUrl}/api/delete-documents`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(['TestCity', 'TestCollection']),
    });
    expect(response.status).toBe(200);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toBe('Documents deleted successfully');
  });

  it('should delete a collection', async () => {
    const collectionName = 'TestCollection';
    const response = await fetch(`${baseUrl}/api/delete-collection/${collectionName}`, {
      method: 'DELETE',
    });
    expect(response.status).toBe(200);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toContain(`Collection ${collectionName} deleted succesfully`);
  });

  it('should update the field value of a document in a collection', async () => {
    // Arrange
    const requestBody = ['Paris', 'Cities', 'Population', 1];

    // Act
    const response = await fetch(`${baseUrl}/api/mutate-field`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    const result = (await response.json()) as ApiResponse;

    // Assert
    expect(response.status).toBe(200);
    expect(result.message).toContain('1');
  });

  it('should update the field value of a document in a collection', async () => {
    // Arrange
    const requestBody = ['Paris', 'Cities', 'Population', 1000000];

    // Act
    const response = await fetch(`${baseUrl}/api/mutate-field`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    const result = (await response.json()) as ApiResponse;

    // Assert
    expect(response.status).toBe(200);
    expect(result.message).toContain('1000000');
  });

  it('id should not be mutable', async () => {
    // Arrange
    const requestBody = ['Paris', 'Cities', 'id', 'foo'];

    // Act
    const response = await fetch(`${baseUrl}/api/mutate-field`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    // Assert
    expect(response.status).toBe(400);
  });

  it('retrieve a document', async () => {
    // Arrange
    const requestBody = ['Paris', 'Cities'];

    // Act
    const response = await fetch(`${baseUrl}/api/get-document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    // Assert
    expect(response.status).toBe(200);
    const document = (await response.json()) as Array<Field>;
    expect(document).toHaveLength(cityDoc1.length);

    document.forEach((item) => {
      expect(cityDoc1).toContainEqual(item);
    });
  });

  it('retrieve an invalid/nonexisting document gives 400', async () => {
    // Arrange
    const requestBody = ['', 'Cities'];

    // Act
    const response = await fetch(`${baseUrl}/api/get-document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    // Assert
    expect(response.status).toBe(400);
  });

  it('add a field', async () => {
    // Arrange
    const requestBody = ['Paris', 'Cities', 'Mayor', 'Anne Hidalgo'];

    // Act
    const response = await fetch(`${baseUrl}/api/add-field`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    // Assert
    expect(response.status).toBe(200);
    const result = (await response.json()) as ApiResponse;
    expect(result.message).toContain('Field added succesfully');
  });

  it('make commit', async () => {
    const response = await fetch(`${baseUrl}/api/commit`);
    expect(response.status).toBe(200);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toContain(`commit made`);
  });

  it('should create a new collection for traversing', async () => {
    const collectionName = 'traverseCollection';
    const response = await fetch(`${baseUrl}/api/new-collection/${collectionName}`);
    expect(response.status).toBe(201);
    const updatedCollectionNames = await response.json();
    expect(updatedCollectionNames).toContain(collectionName);
  });

  it('should insert 10 document into a collection', async () => {
    const collectionName = 'traverseCollection';

    for (let i = 0; i < 10; i++) {
      const document: Array<Field> = [
        { name: 'id', value: i },
        { name: 'Population', value: i * 100 },
      ];
      const response = await fetch(`${baseUrl}/api/insert/${collectionName}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(document),
      });
      expect(response.status).toBe(200);
      const insertedDocument = await response.json();
      expect(insertedDocument).toEqual(expect.arrayContaining(document));
    }
  });

  it('traverse', async () => {
    const requestBody: traverseBody = {
      startValue: 5,
      collectionName: 'traverseCollection',
      fieldName: 'id',
      sortOrder: true, // dit zal stijgend zijn
    };

    const response = await fetch(`${baseUrl}/api/traverse/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    expect(response.status).toBe(200);
    const serverResponse = await response.json();

    // Act
    const responseForDocument = await fetch(`${baseUrl}/api/get-document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([5, 'traverseCollection']),
    });
    const document = (await responseForDocument.json()) as Array<Field>;

    expect(serverResponse).toEqual(expect.arrayContaining(document));
  });

  it('next', async () => {
    for (let i = 6; i < 10; i++) {
      const response = await fetch(`${baseUrl}/api/traverse/next`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      expect(response.status).toBe(200);
      const serverResponse = (await response.json()) as NextIteratorResponse;

      // Act
      const responseForDocument = await fetch(`${baseUrl}/api/get-document`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([i, 'traverseCollection']),
      });
      const document = (await responseForDocument.json()) as Array<Field>;

      expect(serverResponse.document).toEqual(expect.arrayContaining(document));
    }
  });
});
