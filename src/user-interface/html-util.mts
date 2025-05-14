/* c8 ignore start browser */
// @author Arnaud Vauterin, Eknoor Singh, Mats Vanhamel, Ward Van Nuffelen
// @date 2024-02-24

import type { loginResponse, tokenPayload } from '../servermodules/server-request-responses.mjs';
import type { Field, Value } from '../simpledbms.mjs';
import {
  fetchChangeField,
  fetchAddField,
  fetchPage,
  fetchAddDocument,
  fetchStartTransaction,
  fetchCollectionNames,
  fetchSearch,
  fetchCollectionAccess,
} from './fetchers.mjs';
import {
  closePopup,
  openPopup,
  populateCollections,
  populatePopupHeader,
  populateDocuments,
  AlertUser,
} from './html-populators.mjs';
import { handleCollectionClick } from './html-populators.mjs';
import { joinArgs, PAGE_SIZE } from './script.js';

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
  transactionID: number | undefined,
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
  transactionID: number | undefined,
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
 * determine what is the collection of all fields in a collection.*
 * @param documents all documents in a collection
 * @returns all fields in a collection
 */
export function getFieldNamesFromDocuments(documents: Array<Array<Field>>): string[] {
  const setOfFields = new Set<string>();
  let hasId = false;
  documents.forEach((doc) => {
    doc.forEach((field) => {
      if (field.name === 'id') {
        hasId = true;
      } else {
        setOfFields.add(field.name);
      }
    });
  });
  const output = Array.from(setOfFields);
  return hasId ? ['id'].concat(output) : output;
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
      button.setAttribute('selected', 'true');
    } else {
      button.setAttribute('active', 'false');
      button.setAttribute('selected', 'false');
    }
  });
  const loadCollectionButton = document.getElementById('load-collection') as HTMLButtonElement;
  loadCollectionButton.disabled = true;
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
      button.setAttribute('active', 'true');
    } else {
      button.setAttribute('selected', 'false');
      button.setAttribute('active', 'false');
    }
  });
  const loadCollectionButton = document.getElementById('load-collection') as HTMLButtonElement;
  loadCollectionButton.disabled = false;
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

type privileges = { admin: boolean; read: boolean; write: boolean };
export function updatePrivileges(privileges: privileges) {
  const privilegeContainer = document.getElementById('privilege-container');

  if (privilegeContainer) {
    privilegeContainer.style.visibility = 'visible';
  }
  const adminBox = document.getElementById('admin-auth') as HTMLInputElement;
  const readBox = document.getElementById('read-auth') as HTMLInputElement;
  const writeBox = document.getElementById('write-auth') as HTMLInputElement;

  adminBox.textContent = `Admin: ${privileges.admin ? 'Granted' : 'Denied'}`;
  adminBox.className = `privilege ${privileges.admin ? 'granted' : 'denied'}`;

  readBox.textContent = `Read: ${privileges.read ? 'Granted' : 'Denied'}`;
  readBox.className = `privilege ${privileges.read ? 'granted' : 'denied'}`;

  writeBox.textContent = `Write: ${privileges.write ? 'Granted' : 'Denied'}`;
  writeBox.className = `privilege ${privileges.write ? 'granted' : 'denied'}`;
}

type action = 'login' | 'logout' | 'register';
/**
 * this function adds an eventlistener to the login, logout or register button.
 * @param action the button that has been clicked: i.e.: login | logout | register
 */
export function eventListenerAccessControl(action: action) {
  void (async () => {
    const loginContainer = document.getElementById('login-container');
    const logoutContainer = document.getElementById('logout-container');
    if (action === 'logout') {
      if (loginContainer) {
        loginContainer.style.visibility = 'visible';
      }
      if (logoutContainer) {
        logoutContainer.style.visibility = 'hidden';
      }
    } else {
      const username = (document.getElementById('username') as HTMLInputElement).value;
      const password = (document.getElementById('password') as HTMLInputElement).value;
      const response = await fetch(`/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username: username, password: password }),
      });

      const result = (await response.json()) as loginResponse;

      if (response.ok) {
        if (action === 'login') {
          if (result.succesful) {
            if (loginContainer) {
              loginContainer.style.visibility = 'hidden';
            }
            if (logoutContainer) {
              document.getElementById('welcome-message')!.innerHTML = `Welcome, ${username}`;
              logoutContainer.style.visibility = 'visible';
            }
          } else {
            alert(result.message);
          }
        } else if (action === 'register') {
          if (result.succesful) {
            alert(`User ${username} created succesfully!`);
          } else {
            alert(result.message);
          }
        }
      } else {
        alert(result.message);
      }
    }
  })();
}

export function endSession() {
  void (async () => {
    await fetch(`/api/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    const loginContainer = document.getElementById('login-container');
    const logoutContainer = document.getElementById('logout-container');
    const privilegeContainer = document.getElementById('privilege-container');
    if (loginContainer) {
      loginContainer.style.visibility = 'visible';
    }
    if (logoutContainer) {
      logoutContainer.style.visibility = 'hidden';
    }
    if (privilegeContainer) {
      privilegeContainer.style.visibility = 'hidden';
    }
    alert('Session Token Invalid!');
  })();
}

export function updateAuthInformation() {
  void (async () => {
    const response = await fetch(`/me`, {
      method: 'post',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    if (response.ok) {
      const infoMe = (await response.json()) as tokenPayload;
      const privileges = { admin: infoMe.auths.admin, write: infoMe.auths.write, read: infoMe.auths.read };
      updatePrivileges(privileges);
    } else {
      endSession();
    }
  })();
}
export async function searchformFunction(event: SubmitEvent, transactionID: number | undefined) {
  event.preventDefault(); // Prevents page reload
  const query = (document.getElementById('search-query') as HTMLInputElement).value.trim();
  if (query) {
    const documentsToPopulateWith = await fetchSearch(getActiveCollectionName(), query, transactionID);
    if (documentsToPopulateWith) {
      populateDocuments(documentsToPopulateWith, transactionID);
    }
  }
}

/**
 * Start a transaction and save the ID
 */
export async function startTransaction(collectionNames: Set<string>): Promise<void> {
  storeTransactionID(await fetchStartTransaction(collectionNames));
  populateCollections(Array.from(collectionNames), retrieveTransactionID());
}

/**
 * Store the transaction ID in session storage
 * @param transactionID
 */
export function storeTransactionID(transactionID: number | undefined | void): void {
  if (typeof transactionID === 'number') {
    sessionStorage.setItem('transactionID', transactionID.toString());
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

export async function showTransactionPopup() {
  if (sessionStorage.getItem('transactionID') !== 'undefined') return;

  populatePopupHeader('');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = `
    <h2>Start a Transaction</h2>
    <p>Select collections:</p>
    <div id="collections-container" class="collections-container"></div>
    <button id="start-transaction-btn" class="btn btn-black start-transaction-btn">Start</button>
  `;
  openPopup();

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
      closePopup();
      await handleTransactionButtonInitialisation();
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

/**
 * Gets the documentId and potentially the value of the field fieldName
 * of the first portrayed document in the document table
 * returns undefined if there are no documents shown.
 *
 * @param fieldName fieldName of the wanted value
 */
export function getFirstDocIdAndValue(fieldName?: string): [Value | undefined, Value | undefined] {
  const index = 0;
  const id = getValueOfField('id', index);
  let value = undefined;
  if (fieldName) {
    value = getValueOfField(fieldName, index);
  }
  return [id, value];
}

/**
 * Gets the documentId and potentially the value of the field fieldName
 * of the last portrayed document in the document table
 * returns undefined if there are no documents shown.
 *
 * @param fieldName fieldName of the wanted value
 */
export function getLastDocIdAndValue(fieldName?: string): [Value | undefined, Value | undefined] {
  const documentList = document.getElementById('document-list') as HTMLDivElement;
  const documents = documentList.getElementsByClassName('document');
  const index = documents.length - 1;
  const id = getValueOfField('id', index);
  let value = undefined;
  if (fieldName) {
    value = getValueOfField(fieldName, index);
  }
  return [id, value];
}

/**
 * Function makes a bunch of documents so that you dont have to do it.
 */
export async function spamDocuments(): Promise<void> {
  const transactionID = retrieveTransactionID();
  const colName = getActiveCollectionName();
  if (colName === '') return;
  const documents = await fetchPage(colName, false, 1, true, true, transactionID);
  if (documents && documents.length < 1) {
    let id = 'aaa';
    for (let i = 0; i < 1000; i++) {
      if (id === 'zzz') break;
      await fetchAddDocument(
        [
          { name: 'id', value: id },
          { name: 'field', value: Math.floor(Math.random() * 100) },
        ],
        colName,
        transactionID,
      );
      let index = 0;
      let code = id.charCodeAt(id.length - index - 1);
      while (index < id.length) {
        if (code < 'z'.charCodeAt(0)) {
          break;
        }
        id = id.slice(0, id.length - index - 1) + 'a' + id.slice(id.length - index);
        index++;
        code = id.charCodeAt(id.length - index - 1);
      }
      id = id.slice(0, id.length - index - 1) + String.fromCharCode(code + 1) + id.slice(id.length - index);
    }
    const documents = await fetchPage(colName, false, PAGE_SIZE, true, true, transactionID);
    if (documents) {
      const fields = getFieldNamesFromDocuments(documents);
      handleCollectionClick(documents, fields, transactionID);
    }
  }
}

/**
 * Returns the ids and fieldvalues of the last or first
 * documents that were joined and which are currently
 * show in the documents table. Note that
 * startValue is the same since the docs were joined on
 * that value
 *
 * @returns undefined if nothing is shown on the webpage
 */
export function getDocsFromJoin(
  same: boolean,
  next: boolean,
): [Value | undefined, Value | undefined, Value | undefined] {
  let startId1: Value | undefined = undefined;
  let startId2: Value | undefined = undefined;
  let startValue: Value | undefined = undefined;
  if (same) {
    startId1 = getValueOfField('id1', 0);
    startId2 = getValueOfField('id2', 0);
    startValue = getValueOfField(`${joinArgs.fieldName1}`, 0);
  } else {
    const documentList = document.getElementById('document-list') as HTMLDivElement;
    const documents = documentList.getElementsByClassName('document');
    const index = documents.length - 1;
    if (next) {
      startId1 = getValueOfField('id1', index);
      startId2 = getValueOfField('id2', index);
      if (joinArgs.fieldName1 === 'id') {
        startValue = getValueOfField(`${joinArgs.fieldName1}1`, index);
      } else if (joinArgs.fieldName2 === 'id') {
        startValue = getValueOfField(`${joinArgs.fieldName1}1`, index);
      } else {
        startValue = getValueOfField(`${joinArgs.fieldName1}_`, index);
      }
    } else {
      startId1 = getValueOfField('id1', 0);
      startId2 = getValueOfField('id2', 0);
      if (joinArgs.fieldName1 === 'id') {
        startValue = getValueOfField(`${joinArgs.fieldName1}1`, 0);
      } else if (joinArgs.fieldName2 === 'id') {
        startValue = getValueOfField(`${joinArgs.fieldName1}1`, 0);
      } else {
        startValue = getValueOfField(`${joinArgs.fieldName1}_`, 0);
      }
    }
  }
  return [startId1, startId2, startValue];
}

export function getValueOfField(fieldName: string, index: number): Value | undefined {
  const documentList = document.getElementById('document-list') as HTMLDivElement;
  const documents = documentList.getElementsByClassName('document');
  const doc = documents[index];
  if (!doc) return undefined;
  const spans = doc.getElementsByTagName('span');
  let value: Value | undefined = undefined;
  Array.from(spans).forEach((span) => {
    if (span.id === 'field-value-' + fieldName) {
      if (span.querySelector('img') !== null) {
        const img = span.querySelector('img') as HTMLImageElement;
        const temp = img.getAttribute('src');
        if (temp) {
          value = stringToValue('!' + temp.split('data:image;base64,')[1]);
        }
      } else {
        const valueString = span.textContent;
        if (valueString) {
          value = stringToValue(valueString);
        }
      }
    }
  });
  return value;
}

/**
 * Compares two Value objects, where string > number > bool, strings are compared
 * alphabetically, numbers in size, and true > false. Outputs a positive number
 * if v1 > v2, a negative number if v1 < v2, and 0 if v1 === v2
 */
export function compareValues(v1: Value, v2: Value | Buffer): number {
  if (typeof v1 === 'string') return typeof v2 === 'string' ? v1.localeCompare(v2) : 1;
  else if (typeof v1 === 'number')
    return typeof v2 === 'string' ? -1 : typeof v2 === 'boolean' ? 1 : Buffer.isBuffer(v2) ? 1 : v1 - v2;
  else return typeof v2 === 'boolean' ? (v1 ? 1 : 0) - (v2 ? 1 : 0) : -1;
}

/**
 * Function to handle transaction button initialisation.
 * It makes the load, commit and add collectionsbutton buttons disabled until a transaction ID is started. IF one is started, it enables the buttons.
 * it also hides the search bar and shows the transaction button.
 */
export async function handleTransactionButtonInitialisation() {
  const searchbar = document.getElementById('search-container');
  if (searchbar) searchbar.style.visibility = 'hidden';

  const loadCollectionButton = document.getElementById('load-collection') as HTMLButtonElement;
  const commitButton = document.getElementById('floppy-disk-icon') as HTMLButtonElement;
  const addCollectionButton = document.getElementById('add-collection') as HTMLButtonElement;
  const showTransactionButton = document.getElementById('start-transaction-button') as HTMLButtonElement;

  // wilt zeggen dat je gewoon niet op die pagina bent
  if (!loadCollectionButton || !commitButton || !addCollectionButton || !showTransactionButton) {
    return;
  }

  if (retrieveTransactionID() === undefined) {
    loadCollectionButton.disabled = true;
    commitButton.disabled = true;
    addCollectionButton.disabled = true;
    showTransactionButton.style.visibility = 'visible';
    populateCollections([], retrieveTransactionID());
  } else {
    const activeCollection = getActiveCollectionName();
    commitButton.disabled = false;
    addCollectionButton.disabled = false;
    showTransactionButton.style.visibility = 'hidden';
    const collections = await fetchCollectionAccess(retrieveTransactionID()!);
    if (collections) {
      populateCollections(collections, retrieveTransactionID());
      activateCollection(activeCollection);
    }
  }
}

/**
 * E.S.
 * Function used in Login / register / forms to populate the <input type="hidden" name="transactionID"> field with the current transaction ID
 * @param event passed by the html onsubmit() event handler
 */
export async function assignTransactionID(event: Event) {
  const transactionIDInput = document.getElementById('transactionID') as HTMLInputElement;
  event.preventDefault();
  if (retrieveTransactionID() === undefined) {
    await startTransaction(new Set<string>());
  }

  if (transactionIDInput) {
    transactionIDInput.value = String(retrieveTransactionID()); // Set hidden input value
    // Explicitly cast event.target to an HTMLFormElement before calling submit()
    const form = event.target as HTMLFormElement;
    form.submit();
  } else {
    AlertUser('TransactionID Failure', 'Assigning Transaction id failed in the span (hbs view) Contact Eknoor');
  }
}

export function showFlagPopup(userId: string) {
  const userDiv = document.querySelector(`[data-user-id='${userId}']`) as HTMLElement;
  if (!userDiv) return;

  const flagPopup = userDiv.querySelector('.flag-popup') as HTMLElement;
  if (!flagPopup) return;

  flagPopup.style.display = flagPopup.style.display === 'block' ? 'none' : 'block';
}

export function addFlag(userId: string, flag: string) {
  fetch(`/api/add-flag/${userId}/${flag}`, { method: 'POST' })
    .then(() => location.reload())
    .catch((error) => console.log(error));
}

export function removeFlag(userId: string, flag: string) {
  fetch(`/api/remove-flag/${userId}/${flag}`, { method: 'POST' })
    .then(() => location.reload())
    .catch((error) => console.log(error));
}
