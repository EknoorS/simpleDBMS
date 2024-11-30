import type { Field, Value } from '../simpledbms.mjs';

/**
 * TO DO: documentation
 * This function adds all collections to the sidebar of the website.
 *
 *
 */
async function fetchAndPopulateCollections(): Promise<void> {
  const collections = await fetchCollectionNames();
  populateCollections(collections);
}

function populateCollections(collections: Array<string>): void {
  const colHTMLEl = document.getElementById('collections') as HTMLElement;
  colHTMLEl.innerHTML = '';
  collections.forEach((colName) => {
    const div: HTMLDivElement = document.createElement('div');
    div.classList.add('collection')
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
        const fields = getFieldNamesFromDocuments(documents);
        handleCollectionClick(button, documents, fields);
      })();
    });
    const deleteDoc = document.createElement('button');
    deleteDoc.classList.add('small-button');
    deleteDoc.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
    deleteDoc.addEventListener('click', () => {
      fetchDeleteCollection(colName);
      colHTMLEl.removeChild(li);
    });
    div.appendChild(button);
    div.appendChild(deleteDoc);
    li.appendChild(div);
    colHTMLEl.appendChild(li);
  });
}

/**
 * TODO: documentation
 *  */
function populateFields(fields: Array<string>): void {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;

  fieldsContainer.innerHTML = '';
  fields.forEach((field) => {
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
 * TODO: documentation
 *  */
function populateHeader() {
  const documentHeader = document.getElementById('document-header') as HTMLElement;

  documentHeader.innerHTML = '';
  getVisibleFields().forEach((field) => {
    documentHeader.innerHTML += '<span class="field">' + field + '</span>';
  });
  documentHeader.innerHTML += '<span class="dummy-span"></span>';
}

/**
 * TODO: documentation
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
  addDoc.textContent = 'Add document'
  addDoc.addEventListener('click', () => {
    openPopup();
    populateAddDocument();
  })
  addDocumentDiv.appendChild(addDoc);
}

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
      populateCollections(collectionNames);
      closePopup();
    })();
  });
  popupBody.appendChild(makeCollectionButton);
}

function populateEditDocument(doc: Array<Field>, docDiv: HTMLDivElement): void {
  populatePopupHeader('Edit Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';

  doc.forEach((field) => {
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

    if (field.name !== 'id') {
      const deleteFieldButton = document.createElement('button');
      deleteFieldButton.classList.add('small-button');
      deleteFieldButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
      deleteFieldButton.addEventListener('click', () => {
        void (async () => {
          const documentId = getIdValueOfDocument(doc);
          const collectionName = getActiveCollectionName();
          const fieldName = field.name;
          await fetchDeleteField(documentId,collectionName,fieldName);
          popupBody.removeChild(editField);
        })();
      });
      editField.appendChild(deleteFieldButton);
    }
    popupBody.appendChild(editField);
  });

  const applyChangesButton = document.createElement('button') as HTMLInputElement;
  applyChangesButton.textContent = 'Change Fields';
  applyChangesButton.addEventListener('click', () => {
    const newDoc = getNewFieldValues(doc);
    //eknoor function to change document
    updateDocumentFields(docDiv, newDoc);
    console.log('here')
    closePopup();
  });
  popupBody.appendChild(applyChangesButton);
}

function populatePopupHeader(titleString: string) {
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
    //eknoor function to delete document
    documentList.removeChild(docDiv);
    console.log(doc);
  });
  buttonsDiv.appendChild(deleteDoc);

  docDiv.appendChild(buttonsDiv);
}

function populateAddDocument() {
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
      const documentId = getFieldValue(fieldInput, 'id');
      console.log(collectionName);
      console.log(documentId);
      const doc = await fetchAddDocument(documentId, collectionName);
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
 * TO DO: documentation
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
 * TODO: documentation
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

function getNewFieldValues(doc: Array<Field>): Array<Field> {
  const output = new Array<Field>();
  doc.forEach((field) => {
    const inputElement = document.getElementById('field-edit-input-box-' + field.name) as HTMLInputElement;
    const newField = getFieldValue(inputElement, field.name);
    if (newField.value !== '') output.push(newField)
    else output.push(field)
  });
  return output;
}

function getFieldValue(inputElement: HTMLInputElement, fieldName: string): Field {
  const newField: Field = { name: fieldName, value: '' };
  if (inputElement !== null) {
    const textInput = inputElement.value;
    if (textInput !== '') {
      if (textInput === 'true') {
        newField.value = true;
      } else if (textInput === 'false') {
        newField.value = false;
      } else {
        const numericValue = Number(textInput);
        if (!isNaN(numericValue)) {
          newField.value = numericValue;
        } else {
          newField.value = textInput;
        }
      }
    } 
  }
  return newField;
}

function openPopup() {
  const overlay = document.getElementById('overlay') as HTMLDivElement;
  overlay.removeAttribute('view');
}

function closePopup() {
  const overlay = document.getElementById('overlay') as HTMLDivElement;
  overlay.setAttribute('view', 'hidden');
}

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

function getIdValueOfDocument(doc: Array<Field>): Value {
  let output: Value = '';
  doc.forEach(field => {
    if (field.name === 'id') output = field.value;
  });
  return output;
}

function updateDocumentFields(docDiv: HTMLDivElement, newDoc: Array<Field>): void {
  Array.from(docDiv.getElementsByClassName('field-value')).forEach((span) => {
    let key = span.getAttribute('id');
    if (key) {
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
 * TODO: documentation
 *  */
function updateView(currentCollectionDocs: Array<Array<Field>>): void {
  populateHeader();
  populateDocuments(currentCollectionDocs);
}

async function fetchCollectionNames(): Promise<string[]> {
  return fetch('/api/collection-names')
    .then((response) => response.json())
    .then((collections: Array<string>) => {
      return collections;
    });
}

async function fetchDocumentsFromCollection(colName: string): Promise<Array<Array<Field>>> {
  return fetch(`/api/collection/${colName}`)
    .then((response) => response.json())
    .then((documents: Array<Array<Field>>) => {
      return documents;
    });
}

async function fetchCollectionNamesAfterAddingCollection(colName: string): Promise<Array<string>> {
  return fetch(`/api/new-collection/${colName}`)
  .then((response) => response.json())
  .then((collections: Array<string>) => {
    return collections;
  });
}

async function fetchDeleteField( documentId: Value, collectionName: string, fieldName: string): Promise<void> {
  await fetch('api/delete-field', { 
    method: 'delete',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify([documentId, collectionName, fieldName]),})
  .then((response) => response.json())
  .then((message: string) => {
    console.log(message);
  });
}

async function fetchAddDocument(documentId: Field, collectionName: string): Promise<Array<Field>> {
  return fetch(`api/insert/${collectionName}`, { 
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify([documentId]),})
  .then((response) => response.json())
  .then((document: Array<Field>) => {
    return document;
  });
}

function fetchDeleteCollection(collectionName: string) {
  console.log('eknoor will delete:', collectionName)
  //eknoor function to delete collection
}

/**
 * TODO: add to main function? not sure if it will work since i dont know what html calls
 *  */
//This is a mock representation of two collections.
async function main() {
  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('click', () => {
    const activeColName = getActiveCollectionName();
      void (async () => {
        const documents = await fetchDocumentsFromCollection(activeColName);
        updateView(documents);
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
const cities = [cityDoc1, cityDoc2];
const placeDoc1: Array<Field> = [
  { name: 'id', value: 'Eiffel Tower' },
  { name: 'Type', value: 'Monument' },
  { name: 'Region', value: 'Europe' },
];
const placeDoc2: Array<Field> = [
  { name: 'id', value: 'Grand Canyon' },
  { name: 'Type', value: 'Natural' },
  { name: 'Region', value: 'America' },
];
const places = [placeDoc1, placeDoc2];
const collectionsDocs = new Map<string, Array<Array<Field>>>();
collectionsDocs.set('places', places);
collectionsDocs.set('cities', cities);
