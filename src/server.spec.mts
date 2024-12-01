import { describe, it, expect } from 'vitest';
import fetch from 'node-fetch';
import './server';

type ApiResponse = {
  message: string;
};

/**
 * 
let serverProcess: ReturnType<typeof exec>;

beforeAll((done) => {
  // Start the server before tests
  serverProcess = exec('node path/to/your/server.js', (error) => {
    if (error) {
      console.error(`Server error: ${error}`);
    }
  });

  // Wait for the server to start
  setTimeout(done, 1000); // Adjust if the server takes longer to start
});

afterAll(() => {
  // Kill the server process after tests
  if (serverProcess) {
    serverProcess.kill();
  }
});

 */

// run the server on another terminal for the testfile to succeed...

describe('API Endpoints', () => {
  const baseUrl = 'http://localhost:3000';

  it('should serve the homepage', async () => {
    const response = await fetch(`${baseUrl}/`);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('</html>'); // Ensure the response contains HTML
  });

  it('should fetch all collection names', async () => {
    const response = await fetch(`${baseUrl}/api/collection-names`);
    expect(response.status).toBe(200);
    const collectionNames = await response.json();
    expect(collectionNames).toEqual(expect.arrayContaining(['Cities']));
  });

  it('should fetch all documents from a collection', async () => {
    const response = await fetch(`${baseUrl}/api/collection/Cities`);
    expect(response.status).toBe(200);
    const documents = await response.json();
    expect(documents).toEqual(expect.arrayContaining([expect.any(Array)]));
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
    const document = [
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

  it('should delete a collection', async () => {
    const collectionName = 'TestCollection';
    const response = await fetch(`${baseUrl}/api/delete-collection/${collectionName}`, {
      method: 'DELETE',
    });
    expect(response.status).toBe(200);
    const message = (await response.json()) as ApiResponse;
    expect(message.message).toContain(`Collection ${collectionName} deleted succesfully`);
  });

  // test if number given for collectionname crashes the server
  it('should convert the number to a string for collectionname', async () => {
    const response = await fetch(`${baseUrl}/api/delete-field`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([42069, 'Cities', 1010]),
    });
    expect(response.status).toBe(200);
    const message = await response.json();
    expect(message).toBe('Field deleted successfully');
  });

  it('should fetch all documents from a specific collection', async () => {
    // Arrange
    const collectionName = 'Cities';
    const expectedDocument = [
      [
        { name: 'id', value: '42069' },
        { name: 'Population', value: 420 },
        { name: 'Is_capital', value: true },
        { name: '1010', value: 'Yosemite' },
      ],
    ];
  
    // Act
    const response = await fetch(`${baseUrl}/api/collection/${collectionName}`);
    const result = await response.json();
  
    // Assert
    //expect(response.status).toBe(200);
    expect(result).toEqual(expect.arrayContaining(expectedDocument));
  });
  
  //Not implemented in simpledbms so that does not work
  /*
  it('should update the field value of a document in a collection', async () => {
    // Arrange
    const requestBody = ['Paris', 'Cities', 'id', 'Brussel-Zuid'];
  
    // Act
    const response = await fetch(`${baseUrl}/api/mutate-field`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
  
    const result = (await response.json()) as ApiResponse;
  
    // Assert
    expect(response.status).toBe(200);
    expect(result.message).toContain('Brussel-Zuid');
  });
  */
});
