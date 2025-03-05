/* c8 ignore start browser */
// @author Arnaud Vauterin, Eknoor Singh, Mats Vanhamel
// @date 2024-02-23

import type { loginResponse, tokenPayload } from '../server.mjs';
import type { Field, Value } from '../simpledbms.mjs';
import { fetchChangeField, fetchAddField } from './fetchers.mjs';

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
export async function getNewFieldValuesFromExistingFieldsAndFetch(doc: Array<Field>): Promise<Array<Field>> {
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
      await fetchChangeField(documentId, collectionName, newField.name, newField.value);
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
export async function getNewFieldValuesFromNewFieldsAndFetch(documentId: Value): Promise<Array<Field>> {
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
      await fetchAddField(documentId, collectionName, newField.name, newField.value);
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
    const username = (document.getElementById('username') as HTMLInputElement).value;
    const password = (document.getElementById('password') as HTMLInputElement).value;
    console.log(`detected action: ${action}`);
    console.log(`logging in : ${username}`);
    const response = await fetch(`/api/${action}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username: username, password: password }),
    });

    const result = (await response.json()) as loginResponse;

    if (response.ok) {
      const loginContainer = document.getElementById('login-container');
      const logoutContainer = document.getElementById('logout-container');
      const privilegeContainer = document.getElementById('privilege-container');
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
      } else {
        if (loginContainer) {
          loginContainer.style.visibility = 'visible';
        }
        if (logoutContainer) {
          logoutContainer.style.visibility = 'hidden';
        }
        if (privilegeContainer) {
          privilegeContainer.style.visibility = 'hidden';
        }
      }
    } else {
      alert(result.message);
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
    const response = await fetch(`/api/me`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    if (response.status !== 401) {
      const infoMe = (await response.json()) as tokenPayload;
      const privileges = { admin: infoMe.auths.admin, write: infoMe.auths.write, read: infoMe.auths.read };
      updatePrivileges(privileges);
    } else {
      endSession();
    }
  })();
}
