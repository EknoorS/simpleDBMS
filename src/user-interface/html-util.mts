/* c8 ignore start browser */
// @author Arnaud Vauterin, Ward Van Nuffelen
// @date 2024-2-24

import type { Field, Value } from '../simpledbms.mjs';
import {
  fetchChangeField,
  fetchAddField,
  fetchCommit,
  fetchStartTransaction,
  fetchCollectionNames,
} from './fetchers.mjs';
import { populateCollections } from './html-populators.mjs';

/**
 * This function looks at what fields are ticked off in the
 * sidebar and determines what fields are visible.
 *
 * @returns the names of the visible fields
 */
export function getVisibleFields(): string[] {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  const output: string[] = ['id'];

  Array.from(fieldsContainer.getElementsByTagName('div')).forEach((div) => {
    const field = div.getElementsByTagName('input')[0];
    if (field.checked) {
      const temp = field.getAttribute('value');
      if (temp) output.push(temp);
    }
  });
  return output;
}

/**
 * This function get all the names of the fields in the sidebar.
 *
 * @returns the names of the fields in the sidebar
 */
export function getFields(): Set<string> {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  const output = new Set<string>();

  Array.from(fieldsContainer.getElementsByTagName('div')).forEach((div) => {
    const field = div.getElementsByTagName('input')[0];
    const temp = field.getAttribute('value');
    if (temp) output.add(temp);
  });
  return output;
}

/**
 * This function looks at the sidebar to determine which collection
 * is currently active.
 *
 * @returns the name of the active collection
 */
export function getActiveCollectionName(): string {
  const colList = document.getElementById('collections') as HTMLUListElement;
  let output = '';
  Array.from(colList.getElementsByTagName('li')).forEach((listItem) => {
    const button = listItem.getElementsByTagName('button')[0];
    const colName = button.getAttribute('data-collection');
    if (button.getAttribute('active') === 'true' && colName) {
      output = colName;
    }
  });
  return output;
}

/**
 * This function looks at the sidebar to determine which collection
 * is currently active.
 *
 * @returns the name of the active collection
 */
export function getSelectedCollectionName(): string {
  const colList = document.getElementById('collections') as HTMLUListElement;
  let output = '';
  Array.from(colList.getElementsByTagName('li')).forEach((listItem) => {
    const button = listItem.getElementsByTagName('button')[0];
    const colName = button.getAttribute('data-collection');
    if (button.getAttribute('selected') === 'true' && colName) {
      output = colName;
    }
  });
  return output;
}

/**
 * This function looks in the popup body to get the new field
 * values from the fields which already existed in
 * the document. It also send a request to the daemon to update
 * these values.s
 * When the field value was left empty, the old document
 * field value was kept.
 *
 * @param doc the old document which is needed
 * when the user wants to keep old values
 * @returns an array of fields which contain the updated
 * fields
 */
export async function getNewFieldValuesFromExistingFieldsAndFetch(
  doc: Array<Field>,
  transactionID?: number,
): Promise<Array<Field>> {
  const output = new Array<Field>();
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  const documentId = getIdValueOfDocument(doc);
  const collectionName = getActiveCollectionName();
  const array = Array.from(popupBody.getElementsByClassName('edit-field'));
  for (const fieldEditDiv of array) {
    const inputElement = fieldEditDiv.getElementsByTagName('input')[0];
    const temp = inputElement.getAttribute('id');
    const fieldId = temp ? temp : '';
    const fieldName = fieldId.slice(21, fieldId.length);
    const fieldString = inputElement.value;
    if (fieldString !== '') {
      const newField = fieldStringToValue(fieldName, fieldString);
      await fetchChangeField(documentId, collectionName, newField.name, newField.value, transactionID);
      output.push(newField);
    } else {
      doc.forEach((field) => {
        if (field.name === fieldName) output.push(field);
      });
    }
  }
  return output;
}

/**
 * This function looks in the popup body to get the new field
 * values from the fields which did not already exist in
 * the document. It also asks the daemon to add the new fields.
 * When the field name or value was left empty, the field
 * will not be added to the new document.
 *
 * @returns an array of fields which to be added to
 * the document
 */
export async function getNewFieldValuesFromNewFieldsAndFetch(
  documentId: Value,
  transactionID?: number,
): Promise<Array<Field>> {
  const output = new Array<Field>();
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  const collectionName = getActiveCollectionName();
  const array = Array.from(popupBody.getElementsByClassName('add-field'));
  for (const fieldAddDiv of array) {
    const inputName = fieldAddDiv.getElementsByTagName('input')[0];
    const fieldName = inputName.value;
    const inputValue = fieldAddDiv.getElementsByTagName('input')[1];
    const fieldString = inputValue.value;
    const newField = fieldStringToValue(fieldName, fieldString);
    if (fieldName !== '' && fieldString !== '') {
      await fetchAddField(documentId, collectionName, newField.name, newField.value, transactionID);
      //check if field was added since field name should be unique
      output.push(newField);
    }
  }
  return output;
}

/**
 * This function looks at a given field name and a given field value
 * and decides what the new field will be. As the user can only pass strings
 * via input fields, this function turns strings into Values.
 * When the input is 'true' the value will be true (string->boolean)
 * When the input is 'false' the value will be false (string->boolean)
 * When the input string only consists of numbers ('123')
 * the function will turn it to a number (string -> number)
 * All other cases preserve the given string
 *
 * @param newFieldName the name of the field
 * @param newFieldString the value of the field
 * @returns the new field
 */
export function fieldStringToValue(newFieldName: string, newFieldString: string): Field {
  const newField: Field = { name: newFieldName, value: '' };
  if (newFieldString !== '') {
    newField.value = stringToValue(newFieldString);
  }
  return newField;
}

export function stringToValue(fieldString: string): Value {
  if (fieldString === 'true') {
    return true;
  } else if (fieldString === 'false') {
    return false;
  } else {
    const numericValue = Number(fieldString);
    if (!isNaN(numericValue)) {
      return numericValue;
    } else {
      return fieldString;
    }
  }
}

/**
 * This function looks at a given id field value
 * and decides what the new field value will be. As the user can only pass strings
 * via input fields, this function turns strings into Values.
 * When the input string only consists of numbers ('123')
 * the function will turn it to a number (string -> number)
 * All other cases preserve the given string
 *
 * @param newFieldString the value of the field
 * @returns the new field
 */
export function idFieldStringToStringOrNumber(newFieldString: string): string | number {
  let output: string | number = '';
  if (newFieldString !== '') {
    const numericValue = Number(newFieldString);
    if (!isNaN(numericValue)) {
      output = numericValue;
    } else {
      output = newFieldString;
    }
  }
  return output;
}

/**
 * This function looks at all documents in a collection to
 * determine what is the collection of all fields in a collection.
 *
 * @param documents all documents in a collection
 * @returns all fields in a collection
 */
export function getFieldNamesFromDocuments(documents: Array<Array<Field>>): string[] {
  const setOfFields = new Set<string>();
  documents.forEach((doc) => {
    doc.forEach((field) => {
      if (field.name !== 'id') setOfFields.add(field.name);
    });
  });
  const output = Array.from(setOfFields);
  return ['id'].concat(output);
}

/**
 * This function gets an array of field names of a document.
 * It does not include the field name id.
 *
 * @param doc the document we want the field names from
 * @returns the field names of the document
 */
export function getFieldNamesFromDocumentWithoutId(doc: Array<Field>): string[] {
  const output = new Array<string>();
  doc.forEach((field) => {
    if (field.name !== 'id') output.push(field.name);
  });
  return output;
}

/**
 * This function gets the value of the field with name
 * id from a document.
 *
 * @param doc the document we want the id value of
 * @returns the id value
 */
export function getIdValueOfDocument(doc: Array<Field>): Value {
  let output: Value = '';
  doc.forEach((field) => {
    if (field.name === 'id') output = field.value;
  });
  return output;
}

/**
 * This function activates a collection in the collection
 * list. It changes active = false to active = true in the html
 * of the given collection.
 * @param colName name of collection to be activated
 */
export function activateCollection(colName: string) {
  const colList = document.getElementById('collections') as HTMLUListElement;
  Array.from(colList.getElementsByTagName('li')).forEach((listItem) => {
    const button = listItem.getElementsByTagName('button')[0];
    const buttonColName = button.getAttribute('data-collection');
    if (buttonColName === colName) {
      button.setAttribute('active', 'true');
    } else {
      button.setAttribute('active', 'false');
    }
  });
}

/**
 * This function activates a collection in the collection
 * list. It changes active = false to active = true in the html
 * of the given collection.
 * @param colName name of collection to be activated
 */
export function selectCollection(colName: string) {
  const colList = document.getElementById('collections') as HTMLUListElement;
  Array.from(colList.getElementsByTagName('li')).forEach((listItem) => {
    const button = listItem.getElementsByTagName('button')[0];
    const buttonColName = button.getAttribute('data-collection');
    if (buttonColName === colName) {
      button.setAttribute('selected', 'true');
    } else {
      button.setAttribute('selected', 'false');
    }
  });
}

/**
 * This function adds a circle to the title to signal
 * to the user that there are unsaved changes.
 */
export function signalChange() {
  const titleSpan = document.getElementById('title') as HTMLSpanElement;
  titleSpan.textContent = '• Documents Viewer';
}

/**
 * This function removes the circle in the title to signal
 * that changes were saved.
 */
export function signalChangeSaved() {
  const titleSpan = document.getElementById('title') as HTMLSpanElement;
  titleSpan.textContent = 'Documents Viewer';
}

const TIMEOUT_DURATION = 60000 * 60 * 24; // 60 seconds * 60 minutes * 24 hours

/**
 * Start a transaction and save the ID
 */
export async function startTransaction(collectionNames: Set<string>): Promise<void> {
  storeTransactionID(await fetchStartTransaction(collectionNames));
  await populateCollections(Array.from(collectionNames), retrieveTransactionID());
}

/**
 * Store the transaction ID in session storage
 * @param transactionID
 */
export function storeTransactionID(transactionID?: number | void): void {
  if (typeof transactionID === 'number') {
    sessionStorage.setItem('transactionID', transactionID.toString());
    resetTimer();
  } else sessionStorage.setItem('transactionID', 'undefined');
}

/**
 * Retrieve the transaction ID from session storage
 * @returns the transaction ID or 'undefined' if no transaction has started
 */
export function retrieveTransactionID(): number | undefined {
  const storage = sessionStorage.getItem('transactionID');
  if (storage === null || storage === 'undefined') return undefined;
  else return parseInt(storage);
}

let timeoutId: NodeJS.Timeout | null = null;
export function resetTimer() {
  if (timeoutId) clearTimeout(timeoutId);
  timeoutId = setTimeout(() => {
    void (async () => {
      await fetchCommit(retrieveTransactionID()); // Q: Now a transaction is commited when the user is idle for 60 seconds, do we instead need to cancel the commit ???
      storeTransactionID(undefined);
    })();
  }, TIMEOUT_DURATION);
}

export async function showTransactionPopup() {
  if (sessionStorage.getItem('transactionID') !== 'undefined') return;

  const overlay = document.getElementById('overlay-1') as HTMLDivElement;
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;

  popupBody.innerHTML = `
    <h2>Start a Transaction</h2>
    <p>Select collections:</p>
    <div id="collections-container" class="collections-container"></div>
    <button id="start-transaction-btn" class="start-transaction-btn">Start</button>
  `;

  overlay.classList.add('overlay');
  overlay.removeAttribute('view');

  // Fetch collection names
  const collections: string[] = (await fetchCollectionNames()) as string[]; // Fetch the list of collection names
  const collectionsContainer = document.getElementById('collections-container') as HTMLDivElement;

  if (collections.length === 0) {
    collectionsContainer.innerHTML = '<p id="no-collections-message">No collections available.</p>';
  } else {
    for (const collection of collections) {
      const collectionButton = document.createElement('button');
      collectionButton.classList.add('collection-button');
      collectionButton.textContent = collection;
      collectionButton.addEventListener('mousedown', () => {
        collectionButton.classList.toggle('selected');
      });
      collectionsContainer.appendChild(collectionButton);
    }
  }

  // Handle "Start" button click
  const startButton = document.getElementById('start-transaction-btn') as HTMLButtonElement;
  startButton.addEventListener('mousedown', () => {
    void (async () => {
      const selectedCollections = new Set<string>();
      document.querySelectorAll('.collection-button.selected').forEach((btn) => {
        if (btn.textContent !== '') selectedCollections.add(btn.textContent!);
      });
      await startTransaction(selectedCollections);
      overlay.setAttribute('view', 'hidden');
    })();
  });
}

export async function waitForTransactionID(): Promise<void> {
  return new Promise((resolve) => {
    const interval = setInterval(() => {
      if (retrieveTransactionID() !== undefined) {
        clearInterval(interval);
        resolve();
      }
    }, 100); // Check every 100ms
  });
}
