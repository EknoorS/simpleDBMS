// // @author Eknoor Singh, Mats Vanhamel, Vladislav Morozov, Arnaud Vauterin, Ward Van Nuffelen
// // @date 2025-3-13

import { describe, it, expect, afterAll, afterEach, beforeAll } from 'vitest';
import fetch from 'node-fetch';
import jwt from 'jsonwebtoken';
import {
  type addFieldRequest,
  type addFieldResponse,
  type collectionResponse,
  type collectionsNamesResponse,
  type commitResponse,
  type deleteCollectionResponse,
  type deleteDocumentRequest,
  type deleteFieldRequest,
  type deleteFieldResponse,
  type errorResponse,
  type filteredPageRequest,
  type filterRequest,
  type getDocumentRequest,
  type getDocumentResponse,
  type groupRequest,
  type insertResponse,
  type joinPageRequest,
  type joinRequest,
  type mutateFieldRequest,
  type mutateFieldResponse,
  type newCollectionResponse,
  type pageRequest,
  type pageResponse,
  type renameCollectionRequest,
  type renameCollectionResponse,
  type searchRequest,
  type serverResponse,
  type sortedPageRequest,
  type sortRequest,
  type startTransactionRequest,
  type startTransactionResponse,
  type traverseNextResponse,
  type traverseRequest,
  type traverseStartResponse,
} from './servermodules/server-request-responses.mjs';
import { startServer } from './server.mjs';
import { MockFile } from './file.mjs';
import { type Field } from './simpledbms.mjs';
import { randomInt } from 'node:crypto';
import { beforeEach } from 'vitest';
import { NetworkNode } from './sync.mjs';

import type { registerRequest, tokenPayload } from './routes/auth-route.mjs';

const SECRET = 'secret';
const USERNAME = 'admin';
const unsignedToken = { username: USERNAME, userAuth: '111111111' } as tokenPayload;

const token: string = jwt.sign(unsignedToken, SECRET, { expiresIn: '1h' });

describe.sequential('API Endpoints', () => {
  let close: () => void, finishP: Promise<void>;
  let transactionID: number;
  beforeAll(async () => {
    [close, finishP] = await startServer(
      new MockFile(),
      3000,
      new NetworkNode('localhost', 3001),
      [],
      false,
      true,
      true,
    ).catch((error) => {
      console.log('Error while trying to start server in server.test.ts: ', error);
      throw error;
    });

    const requestBody: startTransactionRequest = {
      collectionNames: new Array<string>(),
    };
    const transaction = await fetch(`${baseUrl}/api/start-transaction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
    transactionID = ((await transaction.json()) as startTransactionResponse).result!;
  });
  afterAll(async () => {
    await fetch(`${baseUrl}/api/commit/${transactionID}`, {
      headers: { Cookie: 'token=' + token },
    });
    close();
    await finishP;
  });
  const baseUrl: string = 'http://localhost:3000';

  const cityDoc1: Array<Field> = [
    { name: 'id', value: 'Paris' },
    { name: 'Population', value: 1000000 },
    { name: 'Is_capital', value: true },
  ];

  const cityDoc2: Array<Field> = [
    { name: 'id', value: 'New-York' },
    { name: 'Population', value: 1896187 },
    { name: 'Is_capital', value: false },
    { name: 'Park', value: 'Central Park' },
  ];

  const docA: Array<Field> = [
    { name: 'id', value: 'a' },
    { name: 'field', value: 1 },
  ];

  const docB: Array<Field> = [
    { name: 'id', value: 'b' },
    { name: 'field', value: 2 },
  ];

  const docC: Array<Field> = [
    { name: 'id', value: 'c' },
    { name: 'field', value: 3 },
  ];

  const docD: Array<Field> = [
    { name: 'id', value: 'd' },
    { name: 'field', value: 4 },
  ];

  it('should serve the homepage', async () => {
    const response = await fetch(`${baseUrl}/`);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('</html>'); // Ensure the response contains HTML
  });

  it('should create a new collection Cities', async () => {
    const collectionName = 'Cities';

    const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
      method: 'GET',
      headers: {
        Cookie: 'token=' + token,
      },
    });

    expect(response.status).toBe(201);
    const updatedCollectionNames: newCollectionResponse = (await response.json()) as newCollectionResponse;
    expect(updatedCollectionNames.result).toContain(collectionName);
  });

  it('get all the collections the transaction has access to', async () => {
    const response = await fetch(`${baseUrl}/api/collection-access/${transactionID}`);
    expect(response.status).toBe(200);
    const result: collectionsNamesResponse = (await response.json()) as collectionsNamesResponse;
    expect(result.result).toEqual(['Cities']);
  });

  it('should insert citydoc1 into a collection', async () => {
    const collectionName = 'Cities';

    const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
      body: JSON.stringify({ fields: cityDoc1 }),
    });
    expect(response.status).toBe(200);
    const insertedDocument: insertResponse = (await response.json()) as insertResponse;
    expect(insertedDocument.result).toEqual(expect.arrayContaining(cityDoc1));
  });

  it('should insert citydoc2 into a collection', async () => {
    const collectionName = 'Cities';

    const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
      body: JSON.stringify({ fields: cityDoc2 }),
    });
    expect(response.status).toBe(200);
    const insertedDocument = (await response.json()) as insertResponse;
    expect(insertedDocument.result).toEqual(expect.arrayContaining(cityDoc2));
  });

  it('should fetch all collection names', async () => {
    const response = await fetch(`${baseUrl}/api/collection-names`);
    expect(response.status).toBe(200);
    const collectionNames = (await response.json()) as collectionsNamesResponse;
    expect(collectionNames.result).toEqual(['Cities']);
  });

  it('give status 400 if collection does not exits', async () => {
    const response = await fetch(`${baseUrl}/api/collection/${transactionID}/foo`, {
      headers: { Cookie: 'token=' + token },
    });
    expect(response.status).toBe(400);
  });

  it('should fetch all documents from a collection', async () => {
    const response = await fetch(`${baseUrl}/api/collection/${transactionID}/Cities`, {
      headers: { Cookie: 'token=' + token },
    });
    expect(response.status).toBe(200);
    const documents = (await response.json()) as collectionResponse;
    expect(documents.result).toEqual(expect.arrayContaining([cityDoc1, cityDoc2]));
  });

  it('should create a new collection', async () => {
    const collectionName = 'TestCollection';
    const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
      headers: { Cookie: 'token=' + token },
    });
    expect(response.status).toBe(201);
    const updatedCollectionNames = (await response.json()) as newCollectionResponse;
    expect(updatedCollectionNames.result).toContain(collectionName);
  });

  it('should insert a document into a collection', async () => {
    const collectionName = 'TestCollection';
    const document: Array<Field> = [
      { name: 'id', value: 'TestCity' },
      { name: 'Population', value: 5000 },
    ];
    const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
      body: JSON.stringify({ fields: document }),
    });
    const jsonresponse = (await response.json()) as insertResponse;
    expect(jsonresponse.message).toContain('piemel');
    expect(response.status).toBe(200);
    const insertedDocument = (await response.json()) as insertResponse;
    expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
  });
});

//   it('should delete a field from a document', async () => {
//     const body: deleteFieldRequest = {
//       documentId: 'TestCity',
//       collectionName: 'TestCollection',
//       fieldName: 'Population',
//     };
//     const response = await fetch(`${baseUrl}/api/delete-field/${transactionID}`, {
//       method: 'DELETE',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },

//       body: JSON.stringify(body),
//     });
//     expect(response.status).toBe(200);
//     const message = (await response.json()) as deleteFieldResponse;
//     expect(message.message).toBe('field deleted succesfuly');
//   });

//   it('should delete a document from a collection', async () => {
//     const body: deleteDocumentRequest = {
//       documentId: 'TestCity',
//       collectionName: 'TestCollection',
//     };
//     const response = await fetch(`${baseUrl}/api/delete-documents/${transactionID}`, {
//       method: 'DELETE',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(body),
//     });
//     expect(response.status).toBe(200);
//     const message = (await response.json()) as deleteFieldResponse;
//     expect(message.message).toBe('Document deleted succesfuly');
//   });

//   it('should delete a collection', async () => {
//     const collectionName = 'TestCollection';
//     const response = await fetch(`${baseUrl}/api/delete-collection/${transactionID}/${collectionName}`, {
//       method: 'DELETE',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(200);
//     const message = (await response.json()) as deleteCollectionResponse;
//     expect(message.message).toContain(`Collection ${collectionName} deleted succesfuly`);
//   });

//   it('should update the field value of a document in a collection', async () => {
//     // Arrange
//     const requestBody: mutateFieldRequest = {
//       documentId: 'Paris',
//       collectionName: 'Cities',
//       fieldName: 'Population',
//       newValue: 1,
//     };

//     // Act
//     const response = await fetch(`${baseUrl}/api/mutate-field/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     const result = (await response.json()) as mutateFieldResponse;

//     // Assert
//     expect(response.status).toBe(200);
//     expect(result.message).toContain('1');
//   });

//   it('should update the field value of a document in a collection', async () => {
//     // Arrange
//     const requestBody: mutateFieldRequest = {
//       documentId: 'Paris',
//       collectionName: 'Cities',
//       fieldName: 'Population',
//       newValue: 1000000,
//     };
//     // Act
//     const response = await fetch(`${baseUrl}/api/mutate-field/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     const result = (await response.json()) as mutateFieldResponse;

//     // Assert
//     expect(response.status).toBe(200);
//     expect(result.message).toContain('1000000');
//   });

//   it('retrieve a document', async () => {
//     // Arrange
//     const requestBody: getDocumentRequest = {
//       documentId: 'Paris',
//       collectionName: 'Cities',
//     };
//     // Act
//     let response = await fetch(`${baseUrl}/api/get-document/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     // Assert
//     expect(response.status).toBe(200);
//     const document = (await response.json()) as getDocumentResponse;
//     expect(document.result).toHaveLength(cityDoc1.length);

//     document.result.forEach((item) => {
//       expect(cityDoc1).toContainEqual(item);
//     });
//     response = await fetch(`${baseUrl}/api/get-document/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         documentId: 'Doesnt exist',
//         collectionName: 'Cities',
//       }),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('add a field', async () => {
//     // Arrange
//     const requestBody: addFieldRequest = {
//       documentId: 'Paris',
//       collectionName: 'Cities',
//       fieldName: 'Mayor',
//       fieldValue: 'Anne Hidalgo',
//     };

//     // Act
//     const response = await fetch(`${baseUrl}/api/add-field/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     // Assert
//     expect(response.status).toBe(200);
//     const result = (await response.json()) as addFieldResponse;
//     expect(result.message).toContain('Field added succesfuly');
//   });

//   it('should create a new collection for traversing', async () => {
//     const collectionName = 'traverseCollection';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });

//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });

//   it('should insert 10 document into a collection', async () => {
//     const collectionName = 'traverseCollection';

//     for (let i = 0; i < 10; i++) {
//       const document: Array<Field> = [
//         { name: 'id', value: i },
//         { name: 'Population', value: randomInt(100) },
//         { name: '_Population', value: randomInt(100) },
//       ];
//       const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//         body: JSON.stringify({ fields: document }),
//       });
//       expect(response.status).toBe(200);
//       const insertedDocument = (await response.json()) as insertResponse;
//       expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
//     }
//   });

//   it('next', async () => {
//     for (let i = 6; i < 10; i++) {
//       const response = await fetch(`${baseUrl}/api/traverse/next/${transactionID}`, {
//         method: 'GET',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       });
//       expect(response.status).toBe(400);
//       const serverResponse = (await response.json()) as traverseNextResponse;
//       expect(serverResponse.succesful).toBe(false);
//     }
//   });

//   it('traverse', async () => {
//     const requestBody: traverseRequest = {
//       startValue: 5,
//       collectionName: 'traverseCollection',
//       fieldName: 'id',
//       sortOrder: true, // dit zal stijgend zijn
//     };

//     const response = await fetch(`${baseUrl}/api/traverse/start/${transactionID}`, {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token, // Add the token here
//       },
//       body: JSON.stringify(requestBody),
//     });
//     const serverResponse = (await response.json()) as traverseStartResponse;
//     expect(response.status).toBe(200);

//     const body: getDocumentRequest = {
//       documentId: 5,
//       collectionName: 'traverseCollection',
//     };
//     // Act
//     const responseForDocument = await fetch(`${baseUrl}/api/get-document/${transactionID}`, {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token, // Add the token here
//       },
//       body: JSON.stringify(body),
//     });
//     const document = (await responseForDocument.json()) as getDocumentResponse;

//     expect(serverResponse.result).toEqual(expect.arrayContaining(document.result));
//   });

//   it('next until done', async () => {
//     for (let i = 6; i < 10; i++) {
//       const response = await fetch(`${baseUrl}/api/traverse/next/${transactionID}`, {
//         method: 'GET',
//         headers: {
//           'Content-Type': 'application/json',
//           Cookie: 'token=' + token, // Add the token here
//         },
//       });
//       expect(response.status).toBe(200);
//       const serverResponse = (await response.json()) as traverseNextResponse;
//       expect(serverResponse.done).toBe(false);
//       // Act
//       const body: getDocumentRequest = {
//         documentId: i,
//         collectionName: 'traverseCollection',
//       };
//       const responseForDocument = await fetch(`${baseUrl}/api/get-document/${transactionID}`, {
//         method: 'POST',
//         headers: {
//           'Content-Type': 'application/json',
//           Cookie: 'token=' + token, // Add the token here
//         },
//         body: JSON.stringify(body),
//       });
//       const document = (await responseForDocument.json()) as getDocumentResponse;
//       expect(serverResponse.result).toEqual(document.result);
//     }
//   });

//   it('next when done', async () => {
//     const response = await fetch(`${baseUrl}/api/traverse/next/${transactionID}`, {
//       method: 'GET',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token, // Add the token here
//       },
//     });
//     expect(response.status).toBe(200);
//     const serverResponse = (await response.json()) as traverseNextResponse;
//     expect(serverResponse.done).toBe(true);
//   });

//   it('sort traversable', async () => {
//     const requestBody: sortRequest = {
//       collectionName: 'traverseCollection',
//       fieldName: 'Population',
//       ascending: true,
//     };

//     const response = await fetch(`${baseUrl}/api/sort/${transactionID}`, {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token, // Add the token here
//       },
//       body: JSON.stringify(requestBody),
//     });

//     expect(response.status).toBe(200);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful);
//     for (let i = 0; i < serverResponse.result!.length - 1; i++) {
//       let currentPopulation = null;
//       let nextPopulation = null;
//       for (const field of serverResponse.result![i]) {
//         if (field.name === 'Population') {
//           currentPopulation = field.value;
//         }
//       }
//       for (const field of serverResponse.result![i + 1]) {
//         if (field.name === 'Population') {
//           nextPopulation = field.value;
//         }
//       }
//       expect((currentPopulation as number) <= (nextPopulation as number));
//     }
//   });

//   it('sort non traversable', async () => {
//     const requestBody: sortRequest = {
//       collectionName: 'traverseCollection',
//       fieldName: '_Population',
//       ascending: true,
//     };

//     const response = await fetch(`${baseUrl}/api/sort/${transactionID}`, {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token, // Add the token here
//       },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(200);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful);
//     for (let i = 0; i < serverResponse.result!.length - 1; i++) {
//       let currentPopulation = null;
//       let nextPopulation = null;
//       for (const field of serverResponse.result![i]) {
//         if (field.name === 'Population') {
//           currentPopulation = field.value;
//         }
//       }
//       for (const field of serverResponse.result![i + 1]) {
//         if (field.name === 'Population') {
//           nextPopulation = field.value;
//         }
//       }
//       expect((currentPopulation as number) <= (nextPopulation as number));
//     }
//   });

//   it('filter numbers', async () => {
//     const requestBody: filterRequest = {
//       collectionName: 'traverseCollection',
//       fieldName: 'id',
//       startValue: 5,
//       endValue: 7,
//     };

//     const response = await fetch(`${baseUrl}/api/filter/${transactionID}`, {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token, // Add the token here
//       },
//       body: JSON.stringify(requestBody),
//     });
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(response.status).toBe(200);

//     expect(serverResponse.succesful);
//     for (const result of serverResponse.result!) {
//       // (requestBody.startValue as number)  (requestBody.endValue as number)

//       for (const field of result) {
//         if (field.name === 'id') {
//           expect(
//             (requestBody.startValue as number) <= (field.value as number) &&
//               (field.value as number) <= (requestBody.endValue as number),
//           );
//         }
//       }
//     }
//   });

//   //   // make new collection for filter characters

//   it('should create a new collection for filtering of characters', async () => {
//     const collectionName = 'alphabetCollection';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });
//   it('should insert alphabet into the collection', async () => {
//     const collectionName = 'alphabetCollection';
//     const requests = [];

//     for (let i = 97; i <= 122; i++) {
//       const document: Array<Field> = [
//         { name: 'id', value: i },
//         { name: 'char', value: String.fromCharCode(i) },
//         { name: '_char', value: String.fromCharCode(i) },
//         { name: 'unicode_squared', value: i * i },
//       ];

//       const request = fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//         body: JSON.stringify({ fields: document }),
//       }).then(async (response) => {
//         expect(response.status).toBe(200);
//         const insertedDocument = (await response.json()) as insertResponse;
//         expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
//       });

//       requests.push(request);
//     }

//     await Promise.all(requests); // Wait for all requests to complete
//   });

//   it('filter traversable characters', async () => {
//     const requestBody: filterRequest = {
//       collectionName: 'alphabetCollection',
//       fieldName: 'char',
//       startValue: 'e',
//       endValue: 'x',
//     };

//     const response = await fetch(`${baseUrl}/api/filter/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(response.status).toBe(200);
//     expect(serverResponse.succesful);
//     for (const result of serverResponse.result!) {
//       for (const field of result) {
//         expect(requestBody.startValue <= field.value && field.value <= requestBody.endValue);
//       }
//     }
//   });

//   it('filter non traversable characters', async () => {
//     const requestBody: filterRequest = {
//       collectionName: 'alphabetCollection',
//       fieldName: '_char',
//       startValue: 'e',
//       endValue: 'x',
//     };

//     const response = await fetch(`${baseUrl}/api/filter/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(200);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful);
//     for (const result of serverResponse.result!) {
//       for (const field of result) {
//         expect(requestBody.startValue <= field.value && field.value <= requestBody.endValue);
//       }
//     }
//   });

//   it('renaming a collection', async () => {
//     const requestBody: renameCollectionRequest = {
//       oldName: 'alphabetCollection',
//       newName: 'newNameCollection',
//     };
//     const response = await fetch(`${baseUrl}/api/rename/collection/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(200);
//     const serverResponse = (await response.json()) as renameCollectionResponse;
//     expect(serverResponse.succesful).toBe(true);
//     expect(serverResponse.result).toBe('newNameCollection');
//     expect(serverResponse.message).toContain('newNameCollection');
//     expect(serverResponse.message).toContain('alphabetCollection');
//   });

//   it('should create a new collection for joining', async () => {
//     const collectionName = 'joinCollection1';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });

//   it('should create another new collection for joining', async () => {
//     const collectionName = 'joinCollection2';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });

//   it('should insert document into joinCollection1', async () => {
//     const collectionName = 'joinCollection1';
//     const documents = [
//       [
//         { name: 'id', value: '1' },
//         { name: 'name', value: 'Alice' },
//         { name: 'department', value: 'HR' },
//       ],
//       [
//         { name: 'id', value: '2' },
//         { name: 'name', value: 'Bob' },
//         { name: 'department', value: 'Engineering' },
//       ],
//     ];

//     for (const document of documents) {
//       const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//         body: JSON.stringify({ fields: document }),
//       });
//       expect(response.status).toBe(200);
//       const insertedDocument = (await response.json()) as insertResponse;
//       expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
//     }
//   });

//   it('should insert documents into joinCollection2', async () => {
//     const collectionName = 'joinCollection2';
//     let documents = [
//       { name: 'id', value: 'A' },
//       { name: 'dept', value: 'HR' },
//       { name: 'location', value: 'Building 1' },
//     ];
//     let response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: documents }),
//     });
//     expect(response.status).toBe(200);
//     let insertedDocument = (await response.json()) as insertResponse;
//     expect(insertedDocument.result).toEqual(expect.arrayContaining(documents));

//     documents = [
//       { name: 'id', value: 'B' },
//       { name: 'dept', value: 'Engineering' },
//       { name: 'location', value: 'Building 2' },
//     ];
//     response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: documents }),
//     });
//     expect(response.status).toBe(200);
//     insertedDocument = (await response.json()) as insertResponse;
//     expect(insertedDocument.result).toEqual(expect.arrayContaining(documents));
//   });

//   it('should give error for  inserting citydocfaultive into a collection', async () => {
//     const collectionName = 'Cities';

//     const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: citydocfaultive }),
//     });
//     expect(response.status).toBe(400);
//     const message: insertResponse = (await response.json()) as insertResponse;
//     expect(message.message).toContain('Invalid field format');
//   });
//   const citydocfaultive = [
//     { name: 'id' }, // has no value atrribute for testing purposes
//     { name: 'Population', value: 1000000 },
//     { name: 'Is_capital', value: true },
//   ];

//   const citydocNoId = [
//     // has no id atrribute for testing purposes
//     { name: 'Population', value: 1000000 },
//     { name: 'Is_capital', value: true },
//   ];

//   it('should give error for  inserting no id into a collection', async () => {
//     const collectionName = 'Cities';

//     const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: citydocNoId }),
//     });
//     expect(response.status).toBe(400);
//     const message: insertResponse = (await response.json()) as insertResponse;
//     expect(message.message).toContain('Provide an id for the document');
//   });

//   it('Join collection traversable', async () => {
//     const requestBody: joinRequest = {
//       collectionName1: 'joinCollection1',
//       collectionName2: 'joinCollection2',
//       fieldNames: ['department', 'dept'],
//       otherFieldNameMap: undefined,
//     };
//     const response = await fetch(`${baseUrl}/api/join/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     const serverRes = (await response.json()) as serverResponse;
//     expect(serverRes.succesful).toBe(true);
//     expect(serverRes.result).toContainEqual([
//       { name: 'department/dept', value: 'Engineering' },
//       { name: 'name', value: 'Bob' },
//       { name: 'id', value: '2 - B' },
//       { name: 'location', value: 'Building 2' },
//     ]);

//     expect(serverRes.result).toContainEqual([
//       { name: 'department/dept', value: 'HR' },
//       { name: 'name', value: 'Alice' },
//       { name: 'id', value: '1 - A' },
//       { name: 'location', value: 'Building 1' },
//     ]);
//   });
//   // make it non traversable

//   it('should create a new collection for joining', async () => {
//     const collectionName = '_joinCollection1';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });

//   it('should create another new collection for joining', async () => {
//     const collectionName = '_joinCollection2';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });

//   it('should insert document into joinCollection1', async () => {
//     const collectionName = '_joinCollection1';
//     const documents = [
//       [
//         { name: 'id', value: '1' },
//         { name: 'name', value: 'Alice' },
//         { name: '_department', value: 'HR' },
//       ],
//       [
//         { name: 'id', value: '2' },
//         { name: 'name', value: 'Bob' },
//         { name: '_department', value: 'Engineering' },
//       ],
//     ];

//     for (const document of documents) {
//       const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//         body: JSON.stringify({ fields: document }),
//       });
//       expect(response.status).toBe(200);
//       const insertedDocument = (await response.json()) as insertResponse;
//       expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
//     }
//   });

//   it('should insert documents into joinCollection2', async () => {
//     const collectionName = '_joinCollection2';
//     const documents = [
//       [
//         { name: 'id', value: 'A' },
//         { name: '_dept', value: 'HR' },
//         { name: 'location', value: 'Building 1' },
//       ],
//       [
//         { name: 'id', value: 'B' },
//         { name: '_dept', value: 'Engineering' },
//         { name: 'location', value: 'Building 2' },
//       ],
//     ];

//     for (const document of documents) {
//       const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//         body: JSON.stringify({ fields: document }),
//       });
//       expect(response.status).toBe(200);
//       const insertedDocument = (await response.json()) as insertResponse;
//       expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
//     }
//   });

//   it('Join collection non-traversable', async () => {
//     const requestBody: joinRequest = {
//       collectionName1: '_joinCollection1',
//       collectionName2: '_joinCollection2',
//       fieldNames: ['_department', '_dept'],
//       otherFieldNameMap: undefined,
//     };

//     const response = await fetch(`${baseUrl}/api/join/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     const serverRes = (await response.json()) as serverResponse;
//     expect(serverRes.succesful);

//     expect(serverRes.result).toContainEqual([
//       { name: '_department/_dept', value: 'Engineering' },
//       { name: 'name', value: 'Bob' },
//       { name: 'id', value: '2 - B' },
//       { name: 'location', value: 'Building 2' },
//     ]);

//     expect(serverRes.result).toContainEqual([
//       { name: '_department/_dept', value: 'HR' },
//       { name: 'name', value: 'Alice' },
//       { name: 'id', value: '1 - A' },
//       { name: 'location', value: 'Building 1' },
//     ]);
//   });

//   // grouping test

//   it('should create a new collection for grouping', async () => {
//     const collectionName = 'students';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });

//   it('should insert documents into students (grouping)', async () => {
//     const collectionName = 'students';
//     const documents = [
//       [
//         { name: 'id', value: 'A' },
//         { name: 'grade', value: 5 },
//         { name: 'class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'B' },
//         { name: 'grade', value: 7 },
//         { name: 'class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'C' },
//         { name: 'grade', value: 9 },
//         { name: 'class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'D' },
//         { name: 'grade', value: 4 },
//         { name: 'class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'E' },
//         { name: 'grade', value: 5 },
//         { name: 'class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'F' },
//         { name: 'grade', value: 5 },
//         { name: 'class', value: '2C' },
//       ],
//     ];

//     for (const document of documents) {
//       const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//         body: JSON.stringify({ fields: document }),
//       });
//       expect(response.status).toBe(200);
//       const insertedDocument = (await response.json()) as insertResponse;
//       expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
//     }
//   });

//   it('group students avg', async () => {
//     const requestBody: groupRequest = {
//       colName1: 'students',
//       groupFieldName: 'class',
//       operatorFieldName: 'grade',
//       operator: 'MAX',
//     };
//     const response = await fetch(`${baseUrl}/api/group/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     expect(response.status).toBe(200);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful);
//     expect(serverResponse.result![0][1].value).toBe(9);
//   });

//   it('group students MIN', async () => {
//     const requestBody: groupRequest = {
//       colName1: 'students',
//       groupFieldName: 'class',
//       operatorFieldName: 'grade',
//       operator: 'MIN',
//     };
//     const response = await fetch(`${baseUrl}/api/group/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     expect(response.status).toBe(200);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful);
//     expect(serverResponse.result![0][1].value).toBe(4);
//   });

//   // non traversable now

//   it('should create a new collection for grouping', async () => {
//     const collectionName = 'pupils';
//     const response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);
//     const updatedCollectionNames = (await response.json()) as newCollectionResponse;
//     expect(updatedCollectionNames.result).toContain(collectionName);
//   });

//   it('should insert documents into students (grouping)', async () => {
//     const collectionName = 'pupils';
//     const documents = [
//       [
//         { name: 'id', value: 'A' },
//         { name: '_grade', value: 5 },
//         { name: '_class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'B' },
//         { name: '_grade', value: 7 },
//         { name: '_class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'C' },
//         { name: '_grade', value: 9 },
//         { name: '_class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'D' },
//         { name: '_grade', value: 4 },
//         { name: '_class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'E' },
//         { name: '_grade', value: 5 },
//         { name: '_class', value: '2C' },
//       ],
//       [
//         { name: 'id', value: 'F' },
//         { name: '_grade', value: 5 },
//         { name: '_class', value: '2C' },
//       ],
//     ];

//     for (const document of documents) {
//       const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//         method: 'POST',
//         headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//         body: JSON.stringify({ fields: document }),
//       });
//       expect(response.status).toBe(200);
//       const insertedDocument = (await response.json()) as insertResponse;
//       expect(insertedDocument.result).toEqual(expect.arrayContaining(document));
//     }
//   });

//   it('group students avg non traversable', async () => {
//     const requestBody: groupRequest = {
//       colName1: 'pupils',
//       groupFieldName: '_class',
//       operatorFieldName: '_grade',
//       operator: 'MAX',
//     };
//     const response = await fetch(`${baseUrl}/api/group/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     expect(response.status).toBe(200);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful);
//     expect(serverResponse.result![0][1].value).toBe(9);
//   });

//   it('search cities', async () => {
//     let response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/!Cities`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);

//     response = await fetch(`${baseUrl}/api/insert/${transactionID}/!Cities`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: cityDoc1 }),
//     });
//     expect(response.status).toBe(200);

//     response = await fetch(`${baseUrl}/api/insert/${transactionID}/!Cities`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: cityDoc2 }),
//     });
//     expect(response.status).toBe(200);
//     const requestBody: searchRequest = {
//       collectionName: '!Cities',
//       query: 'mayor',
//     };
//     response = await fetch(`${baseUrl}/api/search/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     expect(response.status).toBe(200);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful);
//     expect(serverResponse.result?.length).toBe(2); // Finds both cities
//   }, 10000);

//   it('get a page', async () => {
//     let response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/page`, {
//       method: 'GET',
//       headers: {
//         Cookie: 'token=' + token,
//       },
//     });
//     expect(response.status).toBe(201);
//     response = await fetch(`${baseUrl}/api/getPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         colName: 'page',
//         startId: false,
//         amount: 3,
//         inclusive: true,
//         sortOrder: true,
//       } as pageRequest),
//     });
//     expect(response.status).toBe(200);
//     let result: pageResponse;
//     result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeTruthy();
//     expect(result.lastPage).toBeFalsy();
//     expect(result.message).toBe('Collection empty');
//     expect(result.result).toBeUndefined();
//     expect(await insertDocument(baseUrl, transactionID, docA, 'page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docB, 'page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docC, 'page')).toBe(200);
//     response = await fetch(`${baseUrl}/api/getPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         colName: 'page',
//         startId: false,
//         amount: 3,
//         inclusive: true,
//         sortOrder: true,
//       } as pageRequest),
//     });
//     expect(response.status).toBe(200);
//     result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeFalsy();
//     expect(result.message).toBe('Page retrieved');
//     expect(result.result).toHaveLength(3);
//     response = await fetch(`${baseUrl}/api/getPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         colName: 'page',
//         startId: 'c',
//         amount: 3,
//         inclusive: false,
//         sortOrder: true,
//       } as pageRequest),
//     });
//     expect(response.status).toBe(200);
//     result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeTruthy();
//     expect(result.message).toBe('Last page');
//     expect(result.result).toBeUndefined();
//   });

//   it('get a joined page', async () => {
//     let response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/join-page-1`, {
//       method: 'GET',
//       headers: {
//         Cookie: 'token=' + token,
//       },
//     });
//     expect(response.status).toBe(201);
//     response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/join-page-2`, {
//       method: 'GET',
//       headers: {
//         Cookie: 'token=' + token,
//       },
//     });
//     expect(response.status).toBe(201);
//     expect(await insertDocument(baseUrl, transactionID, docA, 'join-page-1')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docB, 'join-page-1')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docA, 'join-page-2')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docB, 'join-page-2')).toBe(200);
//     response = await fetch(`${baseUrl}/api/getJoinedPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         collectionName1: 'join-page-1',
//         collectionName2: 'join-page-2',
//         travFieldName1: 'field',
//         travFieldName2: 'field',
//         startId1: false,
//         startValue1: false,
//         startId2: false,
//         startValue2: false,
//         amount: 3,
//         inclusive: true,
//         sortOrder: true,
//         otherFieldNameMap: new Map<string, string>(),
//       } as joinPageRequest),
//     });
//     expect(response.status).toBe(200);
//     let result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeFalsy();
//     expect(result.message).toBe('Page retrieved');
//     expect(result.result).toHaveLength(2);
//     response = await fetch(`${baseUrl}/api/getJoinedPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         collectionName1: 'join-page-1',
//         collectionName2: 'join-page-2',
//         travFieldName1: 'field',
//         travFieldName2: 'field',
//         startId1: 'b',
//         startValue1: 2,
//         startId2: 'b',
//         startValue2: 2,
//         amount: 3,
//         inclusive: false,
//         sortOrder: true,
//         otherFieldNameMap: new Map<string, string>(),
//       } as joinPageRequest),
//     });
//     expect(response.status).toBe(200);
//     result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeTruthy();
//     expect(result.message).toBe('Last page');
//     expect(result.result).toBeUndefined();
//   });

//   it('get a filtered page', async () => {
//     let response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/filter-page`, {
//       method: 'GET',
//       headers: {
//         Cookie: 'token=' + token,
//       },
//     });
//     expect(response.status).toBe(201);
//     expect(await insertDocument(baseUrl, transactionID, docA, 'filter-page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docB, 'filter-page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docC, 'filter-page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docD, 'filter-page')).toBe(200);
//     response = await fetch(`${baseUrl}/api/getFilteredPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         colName: 'filter-page',
//         fieldName: 'field',
//         startIdPage: false,
//         startValuePage: false,
//         amount: 3,
//         inclusive: true,
//         sortOrder: true,
//         endValue: 2,
//         startValue: false,
//       } as filteredPageRequest),
//     });
//     expect(response.status).toBe(200);
//     let result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeFalsy();
//     expect(result.message).toBe('Page retrieved');
//     expect(result.result).toHaveLength(2);
//     response = await fetch(`${baseUrl}/api/getFilteredPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         colName: 'filter-page',
//         fieldName: 'field',
//         startIdPage: false,
//         startValuePage: false,
//         amount: 3,
//         inclusive: true,
//         sortOrder: true,
//         endValue: false,
//         startValue: false,
//       } as filteredPageRequest),
//     });
//     expect(response.status).toBe(200);
//     result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeTruthy();
//     expect(result.message).toBe('Last page');
//     expect(result.result).toBeUndefined();
//   });

//   it('get a sorted page', async () => {
//     let response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/sort-page`, {
//       method: 'GET',
//       headers: {
//         Cookie: 'token=' + token,
//       },
//     });
//     expect(response.status).toBe(201);
//     expect(await insertDocument(baseUrl, transactionID, docA, 'sort-page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docB, 'sort-page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docC, 'sort-page')).toBe(200);
//     expect(await insertDocument(baseUrl, transactionID, docD, 'sort-page')).toBe(200);
//     response = await fetch(`${baseUrl}/api/getSortedPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         colName: 'filter-page',
//         fieldName: 'field',
//         startId: false,
//         startValue: false,
//         amount: 3,
//         inclusive: true,
//         sortOrder: true,
//       } as sortedPageRequest),
//     });
//     expect(response.status).toBe(200);
//     let result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeFalsy();
//     expect(result.message).toBe('Page retrieved');
//     expect(result.result).toHaveLength(3);
//     response = await fetch(`${baseUrl}/api/getSortedPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         colName: 'filter-page',
//         fieldName: 'field',
//         startId: false,
//         startValue: false,
//         amount: 3,
//         inclusive: true,
//         sortOrder: false,
//       } as sortedPageRequest),
//     });
//     expect(response.status).toBe(200);
//     result = (await response.json()) as pageResponse;
//     expect(result.succesful).toBeTruthy();
//     expect(result.emptyCollection).toBeFalsy();
//     expect(result.lastPage).toBeTruthy();
//     expect(result.message).toBe('Last page');
//     expect(result.result).toBeUndefined();
//   });
//   it('should render the flag html page ', async () => {
//     const response = await fetch(`${baseUrl}/flags`, { headers: { Cookie: 'token=' + token } });
//     expect(response.ok).toBe(true);
//   });

//   it('serve the user management page', async () => {
//     const response = await fetch(`${baseUrl}/user-management`, { headers: { Cookie: 'token=' + token } });
//     expect(response.ok).toBe(true);
//   });

//   it('create a new flag', async () => {
//     const flagname = 'flag1';
//     const response = await fetch(`${baseUrl}/api/create-flag/${flagname}`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(200);
//   });

//   it('create a new flag', async () => {
//     const flagname = 'flag2';
//     const response = await fetch(`${baseUrl}/api/create-flag/${flagname}`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(200);
//   });

//   it('make the first user (admin automatically)', async () => {
//     // Create a new user
//     const createUserResponse = await fetch(`${baseUrl}/register`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token="" ' }, // no token for a new user
//       body: JSON.stringify({ username: USERNAME, password: USERNAME, verifiedPassword: USERNAME } as registerRequest),
//     });
//     expect(createUserResponse.ok).toBe(true);
//     const cookie = createUserResponse.headers.get('Cookie');
//     expect(cookie).toBeDefined();
//   });
//   it('Should make a user admin', async () => {
//     // Create a new user
//     const createUserResponse = await fetch(`${baseUrl}/register`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token="" ' }, // no token for a new user
//       body: JSON.stringify({ username: 'user', password: 'user', verifiedPassword: 'user' } as registerRequest),
//     });
//     expect(createUserResponse.ok).toBe(true);
//     const cookie = createUserResponse.headers.get('Cookie');
//     expect(cookie).toBeDefined();

//     // make the user admin (performed by the admin)
//     const response = await fetch(`${baseUrl}/api/make-admin/user`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token }, // the admin is logged in
//     });
//     expect(response.ok).toBe(true);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('is now an admin');
//   });

//   it('Should remove admin rights from a user', async () => {
//     const response = await fetch(`${baseUrl}/api/remove-admin/user`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.ok).toBe(true);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('is now a user');
//   });

//   it('Should add a flag to a user', async () => {
//     const flagname = 'flag1';
//     const response = await fetch(`${baseUrl}/api/add-flag/${USERNAME}/${flagname}`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(200);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('added');
//   });

//   it('Should remove a flag from a user', async () => {
//     const flagname = 'flag1';
//     const response = await fetch(`${baseUrl}/api/remove-flag/${USERNAME}/${flagname}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.ok).toBe(true);
//   });

//   it('serve the me (profile) page ', async () => {
//     const response = await fetch(`${baseUrl}/me`, { headers: { Cookie: 'token=' + token } });
//     expect(response.ok).toBe(true);
//   });

//   it('Redirects when trying to access the user management page without being logged in', async () => {
//     // Create a forged token with the wrong secret

//     const response = await fetch(`${baseUrl}/user-management`, {
//       headers: { Cookie: 'token=' + '' },
//       redirect: 'manual', // prevents fetch from following the redirect
//     });

//     expect(response.headers.get('location')).toBe('/login');
//     expect(response.status).toBe(302);
//   });

//   it('Redirects to login if no token is provided', async () => {
//     const response = await fetch(`${baseUrl}/user-management`, {
//       redirect: 'manual',
//     });

//     expect(response.status).toBe(302);
//     expect(response.headers.get('location')).toBe('/login');
//   });

//   it('Redirects when trying to access the me page without being logged in', async () => {
//     // Create a forged token with the wrong secret
//     const forgedToken = jwt.sign(unsignedToken, 'forged', { expiresIn: '1h' });

//     const response = await fetch(`${baseUrl}/me`, {
//       headers: { Cookie: 'token=' + forgedToken },
//       redirect: 'manual', // prevents fetch from following the redirect
//     });

//     expect(response.status).toBe(302);
//     expect(response.headers.get('location')).toBe('/login');
//   });
//   it('Redirects to login if no token is provided', async () => {
//     const response = await fetch(`${baseUrl}/me`, {
//       redirect: 'manual',
//     });

//     expect(response.status).toBe(302);
//     expect(response.headers.get('location')).toBe('/login');
//   });
//   it('delete a flag', async () => {
//     const flagname = 'flag1';
//     const response = await fetch(`${baseUrl}/api/delete-flag/${flagname}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.ok).toBe(true);
//   });

//   it('Should update permissions for a flag', async () => {
//     const flagName = 'flag2';
//     const permissions = {
//       Users: { read: true, write: true },
//       Cities: { read: true, write: false },
//     };

//     const response = await fetch(`${baseUrl}/api/flags/${flagName}`, {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token,
//       },
//       body: JSON.stringify(permissions),
//     });

//     expect(response.status).toBe(200);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toBe('Permissions updated successfully');
//   });

//   it('serve the flags page', async () => {
//     const response = await fetch(`${baseUrl}/flags`, {
//       method: 'GET',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token,
//       },
//     });
//     expect(response.ok).toBe(true);
//   });

//   it('serve the user-management page', async () => {
//     const response = await fetch(`${baseUrl}/user-management`, {
//       method: 'GET',
//       headers: {
//         'Content-Type': 'application/json',
//         Cookie: 'token=' + token,
//       },
//     });
//     expect(response.ok).toBe(true);
//   });
// });

// describe.sequential('API Recovarble errors', () => {
//   let close: () => void, finishP: Promise<void>;
//   let transactionID: number;
//   beforeAll(async () => {
//     await new Promise((res, _rej) => setTimeout(res, 10)); // idk what this is, but have to wait for something.
//     [close, finishP] = await startServer(
//       new MockFile(),
//       3000,
//       new NetworkNode('localhost', 3001),
//       [],
//       false,
//       true,
//     ).catch((error) => {
//       console.log('Error while trying to start server in server.test.ts: ', error);
//       throw error;
//     });
//     const requestBody: startTransactionRequest = {
//       collectionNames: new Array<string>(),
//     };
//     const transaction = await fetch(`${baseUrl}/api/start-transaction`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     transactionID = ((await transaction.json()) as startTransactionResponse).result!;
//   });
//   afterAll(async () => {
//     close();
//     await finishP;
//     await new Promise((res, _rej) => setTimeout(res, 10)); // idk what this is, but have to wait for something.
//   });
//   const baseUrl = 'http://localhost:3000';

//   it('should throw error adding document with double field', async () => {
//     const collectionName = 'Cities';

//     const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({
//         fields: [
//           { name: 'id', value: 'New-York2' },
//           { name: 'Population', value: 1896187 },
//           { name: 'Population', value: 1 },
//           { name: 'Park', value: 'Central Park' },
//         ],
//       }),
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as insertResponse;
//     expect(serverResponse.message).toContain('was provided more than once in the');
//   });

//   it('bad commit request', async () => {
//     const response = await fetch(`${baseUrl}/api/commit/-5`, {
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//   });

//   it('bad get doc request', async () => {
//     let response = await fetch(`${baseUrl}/api/collection/${transactionID}/doesnt_exist`, {
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);

//     response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/get-doc`, {
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(201);

//     const response69 = await fetch(`${baseUrl}/api/collection/69/get-doc`, {
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response69.status).toBe(400);
//   });

//   it('bad get collection access request', async () => {
//     const response = await fetch(`${baseUrl}/api/collection-access/69420`, {
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//   });

//   it('bad search request', async () => {
//     // TODO fix recoverable
//     const requestBody: searchRequest = {
//       collectionName: '!thiscollectionnamedoesntexist',
//       query: 'qdfqdsf',
//     };
//     const response = await fetch(`${baseUrl}/api/search/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('ERROR remove non existing flag', async () => {
//     const response = await fetch(`${baseUrl}/api/remove-flag/${USERNAME}/DONTEXIST`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('flag is not available');
//   });

//   it('ERROR add non existing flag', async () => {
//     const response = await fetch(`${baseUrl}/api/add-flag/${USERNAME}/DONTEXIST`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('flag is not available');
//   });

//   // remove admin right without being admin
//   it('ERROR remove and make admin right without being admin', async () => {
//     const CreateAdminResponse = await fetch(`${baseUrl}/register`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token="" ' }, // no token for a new user
//       body: JSON.stringify({ username: USERNAME, password: USERNAME, verifiedPassword: USERNAME } as registerRequest),
//     });
//     expect(CreateAdminResponse.ok).toBe(true);
//     const cookieAdmin = CreateAdminResponse.headers.get('Cookie');
//     expect(cookieAdmin).toBeDefined();

//     const createUserResponse = await fetch(`${baseUrl}/register`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token="" ' }, // no token for a new user
//       body: JSON.stringify({ username: 'user', password: 'user', verifiedPassword: 'user' } as registerRequest),
//     });
//     expect(createUserResponse.ok).toBe(true);
//     const cookie = createUserResponse.headers.get('Cookie');
//     expect(cookie).toBeDefined();

//     const response = await fetch(`${baseUrl}/api/remove-admin/${USERNAME}`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + '' },
//     });
//     expect(response.status).toBe(403);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('You are not authorized to perform this action');

//     const responseMake = await fetch(`${baseUrl}/api/make-admin/${USERNAME}`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + '' },
//     });
//     expect(responseMake.status).toBe(403);
//     const ServerresponseMake = (await responseMake.json()) as serverResponse;
//     expect(ServerresponseMake.message).toContain('You are not authorized to perform this action');
//   });

//   it('filter numbers with non existing collection', async () => {
//     const requestBody: filterRequest = {
//       collectionName: 'foo',
//       fieldName: 'id',
//       startValue: 5,
//       endValue: 7,
//     };

//     const response = await fetch(`${baseUrl}/api/filter/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//     const serverResponse: serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.succesful).toBe(false);
//   });

//   it('Join collection', async () => {
//     const requestBody: joinRequest = {
//       collectionName1: 'foo',
//       collectionName2: 'bar',
//       fieldNames: ['department', 'dept'],
//       otherFieldNameMap: new Map<string, string>([['department', 'dept']]),
//     };

//     const response = await fetch(`${baseUrl}/api/join/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     const serverRes = (await response.json()) as serverResponse;
//     expect(serverRes.succesful).toBe(false);
//     expect(response.status).toBe(400);
//   });

//   it('group students non-existing colname', async () => {
//     const requestBody: groupRequest = {
//       colName1: 'teachers', // teachers does not exist
//       groupFieldName: 'class',
//       operatorFieldName: 'grade',
//       operator: 'MIN',
//     };
//     const response = await fetch(`${baseUrl}/api/group/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('group students non-existing', async () => {
//     const requestBody: groupRequest = {
//       colName1: 'teachers', // teachers does not exist
//       groupFieldName: 'playground',
//       operatorFieldName: 'grade',
//       operator: 'MIN',
//     };
//     const response = await fetch(`${baseUrl}/api/group/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('bad join page request', async () => {
//     const requestBody: joinPageRequest = {
//       collectionName1: 'doesnt exist',
//       collectionName2: 'doesnt exist as well',
//       travFieldName1: 'qdfqdsfqsdf',
//       travFieldName2: 'qdfqsdfqsf',
//       startId1: 'qsdf',
//       startId2: 'qdfqdf',
//       startValue1: 'qdfqdsf',
//       startValue2: 'qdfqd',
//       inclusive: true,
//       sortOrder: false,
//       amount: -4,
//       otherFieldNameMap: new Map<string, string>(),
//     };
//     const response = await fetch(`${baseUrl}/api/getJoinedPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     expect(response.ok).toBe(false);
//     expect(response.status).toBe(400);
//   });
// });

// /**
//  *
//  *
//  * NON RECOVARBLE ERRORS
//  *
//  */

// describe.sequential('API Endpoints Errors', () => {
//   let /*close: () => void,*/ finishP: Promise<void>;
//   let transactionID: number;
//   beforeEach(async () => {
//     [, finishP] = await startServer(new MockFile(), 3000, new NetworkNode('localhost', 3001), [], false, true).catch(
//       (error) => {
//         console.log('Error while trying to start server in server.test.ts: ', error);
//         throw error;
//       },
//     );
//     const requestBody: startTransactionRequest = {
//       collectionNames: new Array<string>(),
//     };
//     const transaction = await fetch(`${baseUrl}/api/start-transaction`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     transactionID = ((await transaction.json()) as startTransactionResponse).result!;
//   });
//   afterEach(async () => {
//     await finishP;
//     await new Promise((res, _rej) => setTimeout(res, 10)); // idk what this is, but have to wait for something.
//   }, 300);
//   const baseUrl = 'http://localhost:3000';

//   // delete non existing flag
//   it('delete non existing flag', async () => {
//     const response = await fetch(`${baseUrl}/api/delete-flag/DONTEXIST`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('does not exist');
//   });

//   // remove admin right without being admin
//   it('ERROR remove admin right from non existing user', async () => {
//     const response = await fetch(`${baseUrl}/api/remove-admin/nonEXISTINGuser`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('Document');
//   });

//   // remove admin right without being admin
//   it('ERROR make admin non existing user', async () => {
//     const response = await fetch(`${baseUrl}/api/make-admin/nonEXISTINGuser`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('Document');
//   });

//   // edit permussion non existing flag
//   it('edit permission non existing flag', async () => {
//     const response = await fetch(`${baseUrl}/api/flags/DONTEXIST`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ Users: { read: true, write: true } }),
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('does not exist');
//   });

//   it('add flag to non existing user', async () => {
//     const flagname = 'flag1';
//     // create a flag
//     const response1 = await fetch(`${baseUrl}/api/create-flag/${flagname}`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response1.status).toBe(200);

//     const response = await fetch(`${baseUrl}/api/add-flag/DONTEXIST/${flagname}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('Document');
//   });

//   const cityDoc2: Array<Field> = [
//     { name: 'id', value: 'New-York' },
//     { name: 'Population', value: 1896187 },
//     { name: 'Is_capital', value: false },
//     { name: 'Park', value: 'Central Park' },
//   ];

//   it('should throw error creating a new existing collection Cities', async () => {
//     const collectionName = 'Cities';
//     let response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     response = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//   });

//   it('should throw error adding document into a collection that doenst exist', async () => {
//     const collectionName = 'foo';

//     const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: cityDoc2 }),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('error renaming a collection that doenst exist', async () => {
//     const requestBody: renameCollectionRequest = {
//       oldName: 'foo',
//       newName: 'bar',
//     };
//     const response = await fetch(`${baseUrl}/api/rename/collection/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('error renaming a collection to a collection that already exists', async () => {
//     const collectionName1 = 'Cities';
//     const response1 = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName1}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response1.status).toBe(201);
//     const updatedCollectionNames1: newCollectionResponse = (await response1.json()) as newCollectionResponse;
//     expect(updatedCollectionNames1.result).toContain(collectionName1);

//     const collectionName2 = 'newNameCollection';
//     const response2 = await fetch(`${baseUrl}/api/new-collection/${transactionID}/${collectionName2}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response2.status).toBe(201);
//     const updatedCollectionNames2: newCollectionResponse = (await response2.json()) as newCollectionResponse;
//     expect(updatedCollectionNames2.result).toContain(collectionName2);

//     const requestBody: renameCollectionRequest = {
//       oldName: 'Cities',
//       newName: 'newNameCollection', //collection with this name already exists
//     };
//     const response = await fetch(`${baseUrl}/api/rename/collection/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//     (await response.json()) as errorResponse;
//   });

//   it('error deleting a non-existing collection', async () => {
//     const collectionName = 'foo';
//     const response = await fetch(`${baseUrl}/api/delete-collection/${transactionID}/${collectionName}`, {
//       method: 'DELETE',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//   });

//   it('retrieve an invalid/nonexisting document gives 400', async () => {
//     // Arrange
//     const requestBody = ['', 'Cities'];

//     // Act
//     const response = await fetch(`${baseUrl}/api/get-document/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     // Assert
//     expect(response.status).toBe(400);
//   });

//   it('add a field error', async () => {
//     // Arrange
//     const requestBody: addFieldRequest = {
//       documentId: 'foo',
//       collectionName: 'Cities',
//       fieldName: 'Mayor',
//       fieldValue: 'Anne Hidalgo',
//     };

//     // Act
//     const response = await fetch(`${baseUrl}/api/add-field/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });

//     // Assert
//     expect(response.status).toBe(400);
//   });

//   it('id should not be mutable', async () => {
//     // Arrange
//     const requestBody = ['Paris', 'Cities', 'id', 'foo'];

//     // Act
//     const response = await fetch(`${baseUrl}/api/mutate-field/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     // Assert
//     expect(response.status).toBe(400);
//   });

//   it('traverse', async () => {
//     const requestBody: traverseRequest = {
//       startValue: 5,
//       collectionName: 'foo',
//       fieldName: 'id',
//       sortOrder: false, // dit zal dalend zijn
//     };

//     const response = await fetch(`${baseUrl}/api/traverse/start/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });
//   it('group students avg', async () => {
//     const requestBody: groupRequest = {
//       colName1: undefined as unknown as string,
//       groupFieldName: '',
//       operatorFieldName: undefined as unknown as string,
//       operator: 'MAX',
//     };
//     const response = await fetch(`${baseUrl}/api/group/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('bad filter page request', async () => {
//     const requestBody: filteredPageRequest = {
//       colName: 'doesnt exist',
//       fieldName: 'edfq',
//       startIdPage: 'qsdf',
//       startValuePage: 'qdfqdf',
//       startValue: 'qdfqdsf',
//       endValue: 'qdfqd',
//       inclusive: true,
//       sortOrder: false,
//       amount: -4,
//     };
//     const response = await fetch(`${baseUrl}/api/getFilteredPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('bad sort page request', async () => {
//     const requestBody: sortedPageRequest = {
//       colName: 'doesnt exist',
//       fieldName: 'edfq',
//       startValue: 'qdfqdsf',
//       startId: 'qdsfghq',
//       inclusive: true,
//       sortOrder: false,
//       amount: -4,
//     };
//     const response = await fetch(`${baseUrl}/api/getSortedPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('bad get page request', async () => {
//     const requestBody: pageRequest = {
//       colName: 'doesnt exist',
//       startId: 'qdsfghq',
//       inclusive: true,
//       sortOrder: false,
//       amount: -4,
//     };
//     const response = await fetch(`${baseUrl}/api/getPage/${transactionID}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   // it('bad sort request', async () => {
//   //   const requestBody: sortRequest = {
//   //     collectionName: 'doesnt exist',
//   //     fieldName: 'qdsfghq',
//   //     ascending: false,
//   //   };
//   //   const response = await fetch(`${baseUrl}/api/sort/${transactionID}`, {
//   //     method: 'POST',
//   //     headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//   //     body: JSON.stringify(requestBody),
//   //   });
//   //   expect(response.status).toBe(400);
//   // });

//   it('bad delete doc request', async () => {
//     const requestBody: deleteDocumentRequest = {
//       collectionName: '!doesnt exist',
//       documentId: 'qdfqdsf',
//     };
//     const response = await fetch(`${baseUrl}/api/delete-documents/${transactionID}`, {
//       method: 'DELETE',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     expect(response.status).toBe(400);
//   });

//   it('bad start transaction request', async () => {
//     const response = await fetch(`${baseUrl}/api/start-transaction`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ collectionNames: ['doesnt exist'] } as startTransactionRequest),
//     });
//     expect(response.status).toBe(400);
//   });
//   it('ERROR duplicate creation of a flagname', async () => {
//     await fetch(`${baseUrl}/api/create-flag/flagxxx`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });

//     const response = await fetch(`${baseUrl}/api/create-flag/flagxxx`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain('already exists');
//   });

//   it('ERROR remove flag for non existing user', async () => {
//     // Create a new flag
//     const createFlagResponse = await fetch(`${baseUrl}/api/create-flag/flag1`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     });
//     expect(createFlagResponse.ok).toBe(true);
//     const response = await fetch(`${baseUrl}/api/remove-flag/NONEXISTINGUSER/flag1`, {
//       method: 'POST',
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(400);
//     const serverResponse = (await response.json()) as serverResponse;
//     expect(serverResponse.message).toContain("doesn't exist");
//   });

//   it('should give error for inserting into a non existing collection', async () => {
//     const collectionName = 'foo';
//     const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify({ fields: cityDoc2 }),
//     });
//     expect(response.status).toBe(400);
//   });
// });

// describe.sequential('start and stop server', () => {
//   it('should start and handle server shutdown gracefully', async () => {
//     await new Promise((resolve) => setTimeout(resolve, 100));
//     void (await startServer(new MockFile(), 3000, new NetworkNode('localhost', 3001), [], false, true).catch(
//       (error) => {
//         console.error('Error while trying to start server in server.test.ts:', error);
//         throw error;
//       },
//     ));

//     // Simulate Ctrl+C by emitting SIGINT
//     process.emit('SIGINT');

//     // Optionally, wait a bit to allow shutdown logic to complete
//     await new Promise((resolve) => setTimeout(resolve, 100));
//   });
// });

// describe.sequential('commit', () => {
//   let close: () => void, finishP: Promise<void>;
//   let transactionID: number;
//   beforeAll(async () => {
//     [close, finishP] = await startServer(new MockFile(), 3000, new NetworkNode('localhost', 3001), [], false).catch(
//       (error) => {
//         console.log('Error while trying to start server in server.test.ts: ', error);
//         throw error;
//       },
//     );
//     const requestBody: startTransactionRequest = {
//       collectionNames: new Array<string>(),
//     };
//     const transaction = await fetch(`${baseUrl}/api/start-transaction`, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//       body: JSON.stringify(requestBody),
//     });
//     transactionID = ((await transaction.json()) as startTransactionResponse).result!;
//   });
//   afterAll(async () => {
//     close();
//     await finishP;
//   });
//   const baseUrl = 'http://localhost:3000';
//   it('make commit', async () => {
//     const response = await fetch(`${baseUrl}/api/commit/${transactionID}`, {
//       headers: { Cookie: 'token=' + token },
//     });
//     expect(response.status).toBe(200);
//     const message = (await response.json()) as commitResponse;
//     expect(message.succesful).toBe(true);
//   });
// });

// async function insertDocument(
//   baseUrl: string,
//   transactionID: number,
//   document: Field[],
//   collectionName: string,
// ): Promise<number> {
//   const response = await fetch(`${baseUrl}/api/insert/${transactionID}/${collectionName}`, {
//     method: 'POST',
//     headers: { 'Content-Type': 'application/json', Cookie: 'token=' + token },
//     body: JSON.stringify({
//       fields: document,
//     }),
//   });
//   return response.status;
// }
