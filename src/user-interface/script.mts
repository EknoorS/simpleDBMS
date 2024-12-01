// @author Arnaud Vauterin, ChatGPT
// @date 2024-12-1

import type { Field, Value } from '../simpledbms.mjs';

type ApiResponse = {
  message: string;
};

/**
 * This function populates the sidebar with the given collections, it also
 * adds a delete button to delete any collection.
 *
 * @param collections an array of the names of all the collections
 */
function populateCollections(collections: Array<string>): void {
  const colHTMLEl = document.getElementById('collections') as HTMLElement;
  colHTMLEl.innerHTML = '';
  collections.forEach((colName) => {
    const div: HTMLDivElement = document.createElement('div');
    div.classList.add('collection');
    const li: HTMLElement = document.createElement('li');
    li.setAttribute('class', 'collection-item');
    const button: HTMLButtonElement = document.createElement('button');
    button.setAttribute('id', 'collection-' + colName);
    button.setAttribute('data-collection', colName);
    button.setAttribute('class', 'collection-button');
    button.setAttribute('active', 'false');
    button.innerHTML = colName;
    button.addEventListener('click', () => {
      void (async () => {
        const documents = await fetchDocumentsFromCollection(colName);
        if (documents) {
          const fields = getFieldNamesFromDocuments(documents);
          handleCollectionClick(button, documents, fields);
        }
      })();
    });
    const deleteDoc = document.createElement('button');
    deleteDoc.classList.add('small-button');
    deleteDoc.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
    deleteDoc.addEventListener('click', () => {
      void (async () => {
        await fetchDeleteCollection(colName);
        colHTMLEl.removeChild(li);
      })();
    });
    div.appendChild(button);
    div.appendChild(deleteDoc);
    li.appendChild(div);
    colHTMLEl.appendChild(li);
  });
}

/**
 * This function populates the sidebar with the names of fields,
 * and adds a checkbox to choose the field.
 *
 * @param fields the field names
 *  */
function populateFields(fields: Array<string>): void {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  fieldsContainer.innerHTML = '';
  addFields(fields);
}

/**
 * This function adds more fields to the sidebar and adds a
 * checkbox to choose the field.
 *
 * @param newFields an array of the names of new fields
 */
function addFields(newFields: Array<string>): void {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  newFields.forEach((field) => {
    if (field !== 'id') {
      const label: HTMLLabelElement = document.createElement('label');
      const checkbox: HTMLInputElement = document.createElement('input');
      checkbox.setAttribute('type', 'checkbox');
      checkbox.setAttribute('name', 'field');
      checkbox.setAttribute('value', field);
      label.innerHTML = label.innerHTML + field;
      label.appendChild(checkbox);
      fieldsContainer.appendChild(label);
    }
  });
} 

/**
 * This function populates the header of the documents
 * with the names of all visible fields.
 *  */
function populateHeader(): void {
  const documentHeader = document.getElementById('document-header') as HTMLElement;

  documentHeader.innerHTML = '';
  getVisibleFields().forEach((field) => {
    documentHeader.innerHTML += '<span class="field">' + field + '</span>';
  });
  documentHeader.innerHTML += '<span class="dummy-span"></span>';
}

/**
 * This function populates the middle section to contain documents
 * of a collection. It also adds a button to add a new document.
 *
 * @param documents this is the array of documents
 *  */
function populateDocuments(documents: Array<Array<Field>>): void {
  const documentList = document.getElementById('document-list') as HTMLDivElement;
  const addDocumentDiv = document.getElementById('add-document-div') as HTMLDivElement;
  documentList.innerHTML = '';
  addDocumentDiv.innerHTML = '';
  documents.forEach((doc) => {
    populateDocument(documentList, doc);
  });
  const addDoc = document.createElement('button');
  addDoc.textContent = 'Add document';
  addDoc.addEventListener('click', () => {
    openPopup();
    populateAddDocument();
  });
  addDocumentDiv.appendChild(addDoc);
}

/**
 * This function populates one document in the middle section.
 * It adds all the visible field values of the document to the middle
 * and adds an edit document button and a delete document button.
 *
 * @param documentList a list for all documents
 * @param doc the document
 */
function populateDocument(documentList: HTMLDivElement, doc: Array<Field>): void {
  const div = document.createElement('div');
  div.className = 'document';
  getVisibleFields().forEach((fieldName) => {
    let documentHasField = false;
    doc.forEach((field) => {
      if (field.name === fieldName) {
        div.innerHTML += '<span class="field-value" id="field-value-' + fieldName + '">' + field.value + '</span>';
        documentHasField = true;
      }
    });
    if (!documentHasField) {
      div.innerHTML += '<span class="field-value" id="field-value-' + fieldName + '"></span>';
    }
  });
  const buttonsDiv = document.createElement('div');
  populateDocumentButtons(doc, div, buttonsDiv, documentList);
  documentList.appendChild(div);
}

/**
 * This function populates the popup when the user clicks
 * on the button to add a collection. The popup after consists of a
 * title, a close button, a text field to input the name of the new
 * collection and a save changes button.
 */
function populateAddCollection(): void {
  populatePopupHeader('Add New Collection');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';
  const collectionNameDiv = document.createElement('div');
  collectionNameDiv.classList.add('collection-name');
  const labelName = document.createElement('label');
  labelName.textContent = 'Name:';
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.placeholder = 'enter collection name';
  nameInput.setAttribute('id', 'collection-name-input-box');
  collectionNameDiv.appendChild(labelName);
  collectionNameDiv.appendChild(nameInput);
  popupBody.appendChild(collectionNameDiv);

  const makeCollectionButton = document.createElement('button');
  makeCollectionButton.textContent = 'Make Collection';
  makeCollectionButton.addEventListener('click', () => {
    void (async () => {
      const colName = nameInput.value;
      const collectionNames = await fetchCollectionNamesAfterAddingCollection(colName);
      if (collectionNames) {
        populateCollections(collectionNames);
        closePopup();
      } else {
        //throw error to user
      }
    })();
  });
  popupBody.appendChild(makeCollectionButton);
}

/**
 * This function populates the popup when the user asks to edit a document.
 * The popup after consists of a title, a close button, a collection of input
 * text fields to edit document field values, a button to add an extra field
 * and a button to save changes.
 *
 * @param doc the document to be changed
 * @param docDiv the container in which the document is represented
 */
function populateEditDocument(doc: Array<Field>, docDiv: HTMLDivElement): void {
  populatePopupHeader('Edit Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';
  const documentId = getIdValueOfDocument(doc);

  doc.forEach((field) => {
    if (field.name !== 'id') {
      const editField = document.createElement('div');
      editField.classList.add('edit-field');
      const label = document.createElement('label');
      label.textContent = field.name + ':';
      label.setAttribute('for', 'field-edit-input-box-' + field.name);
      const fieldInput = document.createElement('input');
      fieldInput.type = 'text';
      fieldInput.placeholder = field.value.toString();
      fieldInput.classList.add('field-edit-input-box');
      fieldInput.setAttribute('id', 'field-edit-input-box-' + field.name);
      editField.appendChild(label);
      editField.appendChild(fieldInput);

      const deleteFieldButton = document.createElement('button');
      deleteFieldButton.classList.add('small-button');
      deleteFieldButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
      deleteFieldButton.addEventListener('click', () => {
        void (async () => {
          const documentId = getIdValueOfDocument(doc);
          const collectionName = getActiveCollectionName();
          const fieldName = field.name;
          await fetchDeleteField(documentId, collectionName, fieldName);
          popupBody.removeChild(editField);
        })();
      });
      editField.appendChild(deleteFieldButton);
      popupBody.appendChild(editField);
    }
  });

  const addFieldButton = document.createElement('button');
  addFieldButton.textContent = 'Add New Field';
  addFieldButton.addEventListener('click', () => {
    const addField = document.createElement('div');
    addField.classList.add('add-field');
    const fieldNameInput = document.createElement('input');
    fieldNameInput.type = 'text';
    fieldNameInput.placeholder = 'enter field name';
    fieldNameInput.classList.add('add-field-name-input-box');
    const fieldValueInput = document.createElement('input');
    fieldValueInput.type = 'text';
    fieldValueInput.placeholder = 'enter field value';
    fieldValueInput.classList.add('add-field-value-input-box');
    const deleteFieldButton = document.createElement('button');
    deleteFieldButton.classList.add('small-button');
    deleteFieldButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
    deleteFieldButton.addEventListener('click', () => {
      popupBody.removeChild(addField);
    });
    addField.appendChild(fieldNameInput);
    addField.appendChild(fieldValueInput);
    addField.appendChild(deleteFieldButton);
    popupBody.insertBefore(addField, addFieldButton);
  });
  popupBody.appendChild(addFieldButton);

  const applyChangesButton = document.createElement('button') as HTMLInputElement;
  applyChangesButton.textContent = 'Change Fields';
  applyChangesButton.addEventListener('click', () => {
    const newDocExistingFields = getNewFieldValuesFromExistingFieldsAndFetch(doc);
    const newDocUnexistingFields = getNewFieldValuesFromNewFields(documentId);
    const newDoc = newDocExistingFields.concat(newDocUnexistingFields);
    updateDocumentFields(docDiv, newDoc);
    const fieldNames = getFieldNamesFromDocumentWithoutId(newDoc);
    const fieldNamesAlreadyInSidebar = getFields();
    const newFieldNamesForSidebar = new Array<string>();
    fieldNames.forEach((fieldName) => {
      if (!fieldNamesAlreadyInSidebar.has(fieldName)) newFieldNamesForSidebar.push(fieldName);
    });
    addFields(newFieldNamesForSidebar);
    closePopup();
  });
  popupBody.appendChild(applyChangesButton);
}

/**
 * This function populates the header of the popup.
 * The header will consist of a title and a close button.
 *
 * @param titleString the string to be chosen as title
 */
function populatePopupHeader(titleString: string): void {
  const popupHeader = document.getElementById('popup-header') as HTMLDivElement;
  popupHeader.innerHTML = '';
  //add title
  const title = document.createElement('h4');
  title.textContent = titleString;
  popupHeader.appendChild(title);
  //add close button
  const closePopupButton = document.createElement('button') as HTMLInputElement;
  closePopupButton.textContent = 'x';
  closePopupButton.classList.add('close-button');
  closePopupButton.addEventListener('click', closePopup);
  popupHeader.appendChild(closePopupButton);
}

/**
 * This function adds the buttons to delete and edit a document
 * to the representation of a document.
 * 
 * @param doc the document the buttons will be changing
 * @param docDiv the container of the document
 * @param buttonsDiv the container for the buttons
 * this container is a child of docDiv
 * @param documentList the list all documents live
 * in, this container is a parent of docDiv
*/
function populateDocumentButtons(
  doc: Array<Field>, 
  docDiv: HTMLDivElement, 
  buttonsDiv: HTMLDivElement,
  documentList: HTMLDivElement): void {
  buttonsDiv.innerHTML = '';
  const editDoc = document.createElement('button');
  editDoc.classList.add('small-button');
  editDoc.innerHTML = '<img src="images/modify.svg" id="delete-icon">';
  editDoc.addEventListener('click', () => {
    openPopup();
    populateEditDocument(doc, docDiv);
  });
  buttonsDiv.appendChild(editDoc);
  buttonsDiv.classList.add('document-button-container');

  const deleteDoc = document.createElement('button');
  deleteDoc.classList.add('small-button');
  deleteDoc.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
  deleteDoc.addEventListener('click', () => {
    void ( async () => {
      documentList.removeChild(docDiv);
      await fetchDeleteDocument(getIdValueOfDocument(doc), getActiveCollectionName());
    })();
  });
  buttonsDiv.appendChild(deleteDoc);

  docDiv.appendChild(buttonsDiv);
}

/**
 * This function populates the popup when the user wants to add
 * a document. The popup after consists of a title, a close button
 * a field text input to give the value for id and a save changes button.
*/
function populateAddDocument(): void {
  populatePopupHeader('Add Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';

  const label = document.createElement('label');
  label.textContent = 'id:';
  label.setAttribute('for', 'add-doc-id-input-box');
  const fieldInput = document.createElement('input');
  fieldInput.type = 'text';
  fieldInput.placeholder = 'enter document id here';
  fieldInput.classList.add('field-edit-input-box');
  fieldInput.setAttribute('id', 'add-doc-id-input-box');
  const button = document.createElement('button');
  button.textContent = 'Make Document';
  button.addEventListener('click', () => {
    void (async () => {
      const collectionName = getActiveCollectionName();
      const documentId = idFieldStringToStringOrNumber(fieldInput.value);
      const newDoc: Field = {name: 'id', value: documentId};
      const doc = await fetchAddDocument(newDoc, collectionName);
      //check if document was added documentid should be unique
      const documentList = document.getElementById('document-list') as HTMLDivElement;
      populateDocument(documentList, doc);
      closePopup();
    })();
  })
  
  popupBody.appendChild(label);
  popupBody.appendChild(fieldInput);
  popupBody.appendChild(button)
}

/**
 * This function adds the buttons to delete and edit a document
 * to the representation of a document.
 *
 * @param doc the document the buttons will be changing
 * @param docDiv the container of the document
 * @param buttonsDiv the container for the buttons
 * this container is a child of docDiv
 * @param documentList the list all documents live
 * in, this container is a parent of docDiv
 */
function populateDocumentButtons(
  doc: Array<Field>,
  docDiv: HTMLDivElement,
  buttonsDiv: HTMLDivElement,
  documentList: HTMLDivElement,
): void {
  buttonsDiv.innerHTML = '';
  const editDoc = document.createElement('button');
  editDoc.classList.add('small-button');
  editDoc.innerHTML = '<img src="images/modify.svg" id="delete-icon">';
  editDoc.addEventListener('click', () => {
    openPopup();
    populateEditDocument(doc, docDiv);
  });
  buttonsDiv.appendChild(editDoc);
  buttonsDiv.classList.add('document-button-container');

  const deleteDoc = document.createElement('button');
  deleteDoc.classList.add('small-button');
  deleteDoc.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
  deleteDoc.addEventListener('click', () => {
    void (async () => {
      documentList.removeChild(docDiv);
      await fetchDeleteDocument(getIdValueOfDocument(doc), getActiveCollectionName());
    })();
  });
  buttonsDiv.appendChild(deleteDoc);

  docDiv.appendChild(buttonsDiv);
}

/**
 * This function populates the popup when the user wants to add
 * a document. The popup after consists of a title, a close button
 * a field text input to give the value for id and a save changes button.
 */
function populateAddDocument(): void {
  populatePopupHeader('Add Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';

  const label = document.createElement('label');
  label.textContent = 'id:';
  label.setAttribute('for', 'add-doc-id-input-box');
  const fieldInput = document.createElement('input');
  fieldInput.type = 'text';
  fieldInput.placeholder = 'enter document id here';
  fieldInput.classList.add('field-edit-input-box');
  fieldInput.setAttribute('id', 'add-doc-id-input-box');
  const button = document.createElement('button');
  button.textContent = 'Make Document';
  button.addEventListener('click', () => {
    void (async () => {
      const collectionName = getActiveCollectionName();
      const documentId = idFieldStringToStringOrNumber(fieldInput.value);
      const newDoc: Field = { name: 'id', value: documentId };
      const doc = await fetchAddDocument(newDoc, collectionName);
      if (doc) {
        const documentList = document.getElementById('document-list') as HTMLDivElement;
        populateDocument(documentList, doc);
        closePopup();
      } else {
        //throw error to user
      }
    })();
  });

  popupBody.appendChild(label);
  popupBody.appendChild(fieldInput);
  popupBody.appendChild(button);
}

/**
 * This function looks at what fields are ticked off in the
 * sidebar and determines what fields are visible.
 *
 * @returns the names of the visible fields
 */
function getVisibleFields(): string[] {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  const output: string[] = ['id'];

  Array.from(fieldsContainer.getElementsByTagName('input')).forEach((field) => {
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
function getFields(): Set<string> {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  const output = new Set<string>();

  Array.from(fieldsContainer.getElementsByTagName('input')).forEach((field) => {
    const temp = field.getAttribute('value');
    if (temp) output.add(temp);
  });
  return output;
}

/**
 * This function updates the documents the fields when a user clicks on
 * one of the collections.
 *
 * @param element this is the button of the collection
 * which was clicked
 * @param documents these are the documents of that collection
 * @param fields these are the fields that the user want to see
 *  */
function handleCollectionClick(element: HTMLButtonElement, documents: Array<Array<Field>>, fields: string[]): void {
  const collectionsDiv = document.getElementById('collections') as HTMLUListElement;
  Array.from(collectionsDiv.getElementsByTagName('li')).forEach((listItem) => {
    const button = listItem.getElementsByTagName('button')[0];
    button.setAttribute('active', 'false');
  });
  element.setAttribute('active', 'true');

  populateFields(fields);
  updateView(documents);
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
function getNewFieldValuesFromExistingFieldsAndFetch(doc: Array<Field>): Array<Field> {
  const output = new Array<Field>();
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  const documentId = getIdValueOfDocument(doc);
  const collectionName = getActiveCollectionName();
  Array.from(popupBody.getElementsByClassName('edit-field')).forEach((fieldEditDiv) => {
    const inputElement = fieldEditDiv.getElementsByTagName('input')[0];
    const temp = inputElement.getAttribute('id');
    const fieldId = temp ? temp : '';
    const fieldName = fieldId.slice(21, fieldId.length);
    const fieldString = inputElement.value;
    if (fieldString !== '') {
      const newField = fieldStringToValue(fieldName, fieldString);
      void (async () => {
        await fetchChangeField(documentId, collectionName, newField.name, newField.value);
      })();
      output.push(newField);
    } else {
      doc.forEach((field) => {
        if (field.name === fieldName) output.push(field);
      });
    }
  });
  return output;
}

/**
 * This function looks in the popup body to get the new field
 * values from the fields which did not already exist in
 * the document.
 * When the field name or value was left empty, the field
 * will not be added to the new document.
 *
 * @returns an array of fields which to be added to
 * the document
 */
function getNewFieldValuesFromNewFields(documentId: Value): Array<Field> {
  const output = new Array<Field>();
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  const collectionName = getActiveCollectionName();
  Array.from(popupBody.getElementsByClassName('add-field')).forEach((fieldAddDiv) => {
    const inputName = fieldAddDiv.getElementsByTagName('input')[0];
    const fieldName = inputName.value;
    const inputValue = fieldAddDiv.getElementsByTagName('input')[1];
    const fieldString = inputValue.value;
    const newField = fieldStringToValue(fieldName, fieldString);
    if (fieldName !== '' && fieldString !== '') {
      void (async () => {
        await fetchAddField(documentId, collectionName, newField.name, newField.value);
        //check if field was added since field name should be unique
      })();
      output.push(newField);
    }
  });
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
function fieldStringToValue(newFieldName: string, newFieldString: string): Field {
  const newField: Field = { name: newFieldName, value: '' };
  if (newFieldString !== '') {
    if (newFieldString === 'true') {
      newField.value = true;
    } else if (newFieldString === 'false') {
      newField.value = false;
    } else {
      const numericValue = Number(newFieldString);
      if (!isNaN(numericValue)) {
        newField.value = numericValue;
      } else {
        newField.value = newFieldString;
      }
    }
  }
  return newField;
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
function idFieldStringToStringOrNumber(newFieldString: string): string | number {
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
 * This function opens the popup
 */
function openPopup() {
  const overlay = document.getElementById('overlay') as HTMLDivElement;
  overlay.removeAttribute('view');
}

/**
 * This function closes the popup
 */
function closePopup() {
  const overlay = document.getElementById('overlay') as HTMLDivElement;
  overlay.setAttribute('view', 'hidden');
}

/**
 * This function looks at the sidebar to determine which collection
 * is currently active.
 *
 * @returns the name of the active collection
 */
function getActiveCollectionName(): string {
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
 * This function looks at all documents in a collection to
 * determine what is the collection of all fields in a collection.
 *
 * @param documents all documents in a collection
 * @returns all fields in a collection
 */
function getFieldNamesFromDocuments(documents: Array<Array<Field>>): string[] {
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
function getFieldNamesFromDocumentWithoutId(doc: Array<Field>): string[] {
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
function getIdValueOfDocument(doc: Array<Field>): Value {
  let output: Value = '';
  doc.forEach((field) => {
    if (field.name === 'id') output = field.value;
  });
  return output;
}

/**
 * This function updates the field of one document
 * on the website.
 *
 * @param docDiv the container the document lives in
 * @param newDoc the new document containing the new values
 */
function updateDocumentFields(docDiv: HTMLDivElement, newDoc: Array<Field>): void {
  Array.from(docDiv.getElementsByClassName('field-value')).forEach((span) => {
    let key = span.getAttribute('id');
    if (key && key !== 'field-value-id') {
      key = key.slice(12, key.length);
      let newValue: Value = '';
      newDoc.forEach((field) => {
        if (field.name === key) newValue = field.value;
      });
      span.textContent = newValue.toString();
    }
  });
  const buttonsDiv = docDiv.getElementsByTagName('div')[0];
  const documentList = document.getElementById('document-list') as HTMLDivElement;
  populateDocumentButtons(newDoc, docDiv, buttonsDiv, documentList);
}

/**
 * This function updates the document header and document list.
 *
 * @param currentCollectionDocs the documents of the current collection
 *  */
function updateView(currentCollectionDocs: Array<Array<Field>>): void {
  populateHeader();
  populateDocuments(currentCollectionDocs);
}

/**
 * This function fetches the names of the collections
 * of the database from the daemon.
 *
 * @returns the names of the collections
 */
async function fetchCollectionNames(): Promise<string[] | void> {
  const response = await fetch('/api/collection-names');
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const collections = (await response.json()) as Array<string>;
    return collections;
  }
}

/**
 * This function fetches the documents of a collection
 * from the daemon.
 *
 * @param colName the name of the collection to get the documents from
 * @returns the documents of the collection
 */
async function fetchDocumentsFromCollection(colName: string): Promise<Array<Array<Field>> | void> {
  const response = await fetch(`/api/collection/${colName}`);
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const documents = (await response.json()) as Array<Array<Field>>;
    return documents;
  }
}

/**
 * This function fetches the names of the collections
 * of the database from the daemion, after asking to
 * add a new collection to the daemon.
 *
 * @param colName the name of the new collection
 * @returns the names of the collections
 */
async function fetchCollectionNamesAfterAddingCollection(colName: string): Promise<Array<string> | void> {
  const response = await fetch(`/api/new-collection/${colName}`);
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const collections = (await response.json()) as Array<string>;
    return collections;
  }
}

/**
 * This function asks the daemon to delete a field from a document.
 *
 * @param documentId the id value of the document
 * @param collectionName the collection the document lives in
 * @param fieldName the name of the to be deleted field
 */
async function fetchDeleteField(documentId: Value, collectionName: string, fieldName: string): Promise<void> {
  const response = await fetch('api/delete-field', {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const message = (await response.json()) as string;
    console.log(message);
  }
}

/**
 * This function asks the daemon to add a document to a collection
 *
 * @param documentId the id field of the new document
 * @param collectionName the name of the collection
 * where we want to add the document
 * @returns the document added to the collection
 */
async function fetchAddDocument(documentId: Field, collectionName: string): Promise<Array<Field> | void> {
  const response = await fetch(`api/insert/${collectionName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const documents = (await response.json()) as Array<Field>;
    return documents;
  }
}

/**
 * This fucntion asks the daemon to delete a collection.
 *
 * @param collectionName the name of the collection which
 * we want to delete
 */
async function fetchDeleteCollection(collectionName: string): Promise<void> {
  const response = await fetch(`api/delete-collection/${collectionName}`, {
    method: 'delete',
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
}

/**
 * This function fetches the collectionNames from the daemon,
 * and populates the sidebar with these collections, it also
 * adds a delete button to delete any collection.
 */
async function fetchAndPopulateCollections(): Promise<void> {
  const collections = await fetchCollectionNames();
  if (collections) {
    populateCollections(collections);
  }
}

/**
 * This function asks the daemon to commit the changes
 * made in the database.
 * If a crash occurs before a commit, all uncommited
 * changes are lost.
 */
async function fetchCommit(): Promise<void> {
  const response = await fetch('api/commit');
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
}

/**
 * This functions asks the daemon to delete a document
 * out of a collection.
 *
 * @param documentId the Id value of the document
 * @param collectionName the name of the collection in
 * which the document lives
 */
async function fetchDeleteDocument(documentId: Value, collectionName: string): Promise<void> {
  const response = await fetch('api/delete-documents', {
    method: 'delete',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
}

/**
 * This function asks the daemon to change the field value
 * of a document in a collection.
 *
 * @param documentId the id value of the document
 * @param collectionName the name of the collection
 * @param fieldName the name of the field
 * @param fieldValue the new value the field should have
 */
async function fetchChangeField(
  documentId: Value,
  collectionName: string,
  fieldName: string,
  fieldValue: Value,
): Promise<void> {
  const response = await fetch('/api/mutate-field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
    return;
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
}

/**
 * This function asks the daemon to add a field
 * to a document in a collection.
 *
 * @param documentId the id value of a document
 * @param collectionName the name of the collection
 * @param fieldName the name of the new field
 * @param fieldValue the value of the new field
 */
async function fetchAddField(
  documentId: Value,
  collectionName: string,
  fieldName: string,
  fieldValue: Value,
): Promise<void> {
  const response = await fetch('/api/add-field', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue]),
  });
  if (!response.ok) {
    const error = (await response.json()) as Error;
    console.log(error);
  } else {
    const result = (await response.json()) as ApiResponse;
    console.log(result.message);
  }
}

/**
 * This function asks the daemon to change the field value 
 * of a document in a collection.
 * 
 * @param documentId the id value of the document 
 * @param collectionName the name of the collection
 * @param fieldName the name of the field 
 * @param fieldValue the new value the field should have
 */
async function fetchChangeField(
  documentId: Value,
  collectionName: string, 
  fieldName: string, 
  fieldValue: Value
): Promise<void> {
  await fetch('/api/mutate-field', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue])
  })
  .then((response) => response.json())
  .then((res: ApiResponse) => console.log(res.message))
}

/**
 * This function asks the daemon to add a field
 * to a document in a collection.
 * 
 * @param documentId the id value of a document 
 * @param collectionName the name of the collection
 * @param fieldName the name of the new field
 * @param fieldValue the value of the new field
 */
async function fetchAddField(
  documentId: Value,
  collectionName: string,
  fieldName: string,
  fieldValue: Value,
): Promise<void> {
  await fetch('/api/add-field', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify([documentId, collectionName, fieldName, fieldValue])
  })
  .then((response) => response.json())
  .then((res: ApiResponse) => console.log(res.message))
}

/**
 * Main function to be run by html
 *  */
async function main() {
  const navbar = document.getElementById('navbar') as HTMLDivElement;
  const commitButton = document.createElement('button');
  commitButton.classList.add('medium-button');
  commitButton.innerHTML = '<img src="images/floppy-disk.svg" id="floppy-disk-icon">';
  commitButton.addEventListener('click', () => {
    void (async () => {
      await fetchCommit();
    })();
  });
  navbar.appendChild(commitButton);

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('click', () => {
    const activeColName = getActiveCollectionName();
    void (async () => {
      const documents = await fetchDocumentsFromCollection(activeColName);
      if (documents) {
        updateView(documents);
      }
    })();
  });

  await fetchAndPopulateCollections();

  const colAddButton = document.getElementById('add-collection') as HTMLInputElement;
  colAddButton.addEventListener('click', () => {
    openPopup();
    populateAddCollection();
  });
}
main().catch(console.error);
