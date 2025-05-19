/* c8 ignore start browser */
// @author Arnaud Vauterin, Ward Van Nuffelen
// @date 2024-3-13

import {
  fetchDocumentsFromCollection,
  fetchDeleteCollection,
  fetchDeleteField,
  fetchDeleteDocument,
  fetchAddDocument,
  fetchStartIterator,
  fetchNextIterator,
  fetchGroup,
  fetchRenameCollection,
  fetchCollectionAccessAfterAddingCollection,
  fetchPage,
  fetchSortedPage,
  fetchFilteredPage,
  fetchJoinedPage,
  fetchHNSWpossibility,
  fetchBuildIndex,
  fetchDeleteIndex,
} from './fetchers.mjs';
import {
  getFieldNamesFromDocuments,
  getActiveCollectionName,
  getSelectedCollectionName,
  getNewFieldValuesFromExistingFieldsAndFetch,
  getNewFieldValuesFromNewFieldsAndFetch,
  getVisibleFields,
  getIdValueOfDocument,
  idFieldStringToStringOrNumber,
  stringToValue,
  selectCollection,
  signalChange,
  fieldStringToValue,
  activateCollection,
  getFirstDocIdAndValue,
  getLastDocIdAndValue,
  getDocsFromJoin,
  retrieveTransactionID,
} from './html-util.mjs';
import type { Field, Value } from '../simpledbms.mjs';
import { state, PAGE_SIZE, sortArgs, filterArgs, joinArgs } from './script.js';

/**
 * This function populates the sidebar with the given collections, it also
 * adds a delete button to delete any collection.
 *
 * @param collections an array of the names of all the collections
 */
export async function populateCollections(
  collections: Array<string>,
  transactionID: number | undefined,
): Promise<void> {
  const colHTMLEl = document.getElementById('collections') as HTMLElement;
  if (!colHTMLEl) {
    return;
  }
  colHTMLEl.innerHTML = '';
  const collectionSelector1 = document.getElementById('join-collection-selector-1') as HTMLSelectElement;
  collectionSelector1.innerHTML = '';
  const collectionSelector2 = document.getElementById('join-collection-selector-2') as HTMLSelectElement;
  collectionSelector2.innerHTML = '';
  const collectionSelector3 = document.getElementById('group-collection-selector') as HTMLSelectElement;
  collectionSelector3.innerHTML = '';
  if (collections.length === 0) {
    colHTMLEl.innerHTML = '<span class="no-collections">No collections available</span>';
    return;
  }

  const possibilities = await fetchHNSWpossibility(collections, transactionID);

  collections.forEach((colName, i) => {
    if (possibilities !== undefined) {
      const possibility = possibilities[i];

      populateCollection(colName, transactionID, possibility);
    } else {
      populateCollection(colName, transactionID);
    }
  });
}

export function populateCollection(colName: string, transactionID: number | undefined, possibility?: boolean): void {
  const colHTMLEl = document.getElementById('collections') as HTMLElement;
  const collectionSelector1 = document.getElementById('join-collection-selector-1') as HTMLSelectElement;
  const collectionSelector2 = document.getElementById('join-collection-selector-2') as HTMLSelectElement;
  const collectionSelector3 = document.getElementById('group-collection-selector') as HTMLSelectElement;

  let indexHTMLButton = '';

  if (possibility === false) {
    indexHTMLButton = `        
      <button class="small-button icon-button indexButton"  data-collection="${colName}">
        <img src="images/wrench.svg" class="wrench-icon" title="Build index" data-collection="${colName}">
      </button>`;
  }
  if (possibility === true) {
    indexHTMLButton = `        
      <button class="small-button icon-button indexButton" data-collection="${colName}">
        <img src="images/bomb.svg" class="bomb-icon" title="Delete index" data-collection="${colName}">
      </button>`;
  }

  const html = `
  <li class="collection-item no-bullets">
    <div class="collection">
      <button 
        id="collection-${colName}" 
        data-collection="${colName}" 
        class="collection-button" 
        active="false" 
        selected="false"
      >
        ${colName}
      </button>
      <div class="collection-side-buttons"> 
        <button class="small-button icon-button">
          <img src="images/modify.svg" id="edit-icon">
        </button>
        <button class="small-button icon-button">
          <img src="images/delete.svg" id="delete-icon">
        </button>
        ${indexHTMLButton} 
      </div> 
    </div>
  </li>
`;

  colHTMLEl.insertAdjacentHTML('beforeend', html);

  // Get the inserted elements
  const li = colHTMLEl.lastElementChild as HTMLElement;
  const button = li.querySelector('.collection-button') as HTMLButtonElement;
  const [renameDoc, deleteDoc] = li.querySelectorAll('.small-button');

  button.addEventListener('click', () => {
    selectCollection(colName);
  });

  renameDoc.addEventListener('click', () => {
    populateEditCollection(colName, li, transactionID);
  });

  deleteDoc.addEventListener('click', () => {
    void (async () => {
      await deleteCollection(colName, transactionID);
      signalChange();
      colHTMLEl.removeChild(li);
    })();
  });

  const iconButton = li.querySelector('.indexButton') as HTMLButtonElement;
  const iconImg = iconButton?.querySelector('img') as HTMLImageElement;

  if (iconButton && iconImg) {
    iconButton.addEventListener('click', () => {
      void (async () => {
        const isCurrentlyWrench = iconImg.getAttribute('src') === 'images/wrench.svg';

        // Toggle the image

        const collectionName = colName;

        try {
          if (isCurrentlyWrench) {
            console.log(iconButton);

            // hide the icon and show the spinner
            iconImg.style.display = 'none';
            const spinner = document.createElement('div');
            spinner.className = 'spinner-grow spinner-grow-sm';
            iconButton.appendChild(spinner);

            await fetchBuildIndex(collectionName, transactionID);

            // show the apporpriate icon and remove the spinner
            iconButton.removeChild(spinner);
            iconImg.setAttribute('src', 'images/bomb.svg');
            iconImg.setAttribute('class', 'bomb-icon');
            iconImg.setAttribute('title', 'Delete index');
            iconImg.style.display = '';
          } else {
            await fetchDeleteIndex(collectionName, transactionID);
            iconImg.setAttribute('src', isCurrentlyWrench ? 'images/bomb.svg' : 'images/wrench.svg');
          }
        } catch (error) {
          console.error('Failed to toggle index:', error);
        }
      })();
    });
  }

  // Add collection options
  const optionHTML = (id: string) => `<option id="${id}" value="${colName}">${colName}</option>`;
  collectionSelector1.insertAdjacentHTML('beforeend', optionHTML('collection-option-1-' + colName));
  collectionSelector2.insertAdjacentHTML('beforeend', optionHTML('collection-option-2-' + colName));
  collectionSelector3.insertAdjacentHTML('beforeend', optionHTML('collection-option-group-' + colName));
}

/**
 * This function deletes a collection and changes a lot of
 * things in the sidebar because the collection has been deleted.
 *
 * @param colName the name of the collection
 */
export async function deleteCollection(colName: string, transactionID: number | undefined) {
  await fetchDeleteCollection(colName, transactionID);
  if (colName === getActiveCollectionName()) {
    const fieldsBox = document.getElementById('fields') as HTMLDivElement;
    fieldsBox.innerHTML = '';
    const documentHeader = document.getElementById('document-header') as HTMLDivElement;
    documentHeader.innerHTML = '';
    const documentList = document.getElementById('document-list') as HTMLDivElement;
    documentList.innerHTML = '';
    const documentAddDiv = document.getElementById('add-document-div') as HTMLDivElement;
    documentAddDiv.innerHTML = '';
  }
  const collectionSelector1 = document.getElementById('join-collection-selector-1') as HTMLSelectElement;
  const collectionSelector2 = document.getElementById('join-collection-selector-2') as HTMLSelectElement;
  const collectionSelector3 = document.getElementById('group-collection-selector') as HTMLSelectElement;
  const collectionOption1 = document.getElementById('collection-option-1-' + colName) as HTMLOptionElement;
  const collectionOption2 = document.getElementById('collection-option-2-' + colName) as HTMLOptionElement;
  const collectionOption3 = document.getElementById('collection-option-group-' + colName) as HTMLOptionElement;
  collectionSelector1.removeChild(collectionOption1);
  collectionSelector2.removeChild(collectionOption2);
  collectionSelector3.removeChild(collectionOption3);
  clearPageDiv();
}

/**
 * This function populates the sidebar with the names of fields,
 * and adds a checkbox to choose the field.
 *
 * @param fields the field names
 *  */
export function populateFields(fields: Array<string>): void {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  fieldsContainer.innerHTML = '';
  /*const fieldsSelectorIterate = document.getElementById('field-selector-iterate') as HTMLSelectElement;
  fieldsSelectorIterate.innerHTML = '';
  const fieldsSelectorSort = document.getElementById('field-selector-sort') as HTMLSelectElement;
  fieldsSelectorSort.innerHTML = '';
  const fieldsSelectorFilter = document.getElementById('field-selector-filter') as HTMLSelectElement;
  fieldsSelectorFilter.innerHTML = '';*/
  addFieldsToSidebar(fields);
}

/**
 * This function adds more fields to the sidebar and adds a
 * checkbox to choose the field.
 *
 * @param newFields an array of the names of new fields
 */
export function addFieldsToSidebar(newFields: Array<string>): void {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  /*const fieldsSelectorIterate = document.getElementById('field-selector-iterate') as HTMLSelectElement;
  const fieldSelectorSort = document.getElementById('field-selector-sort') as HTMLSelectElement;
  const fieldSelectorFilter = document.getElementById('field-selector-filter') as HTMLSelectElement;*/
  newFields.forEach((field) => {
    if (field !== 'id') {
      const fieldDiv = document.createElement('div');
      fieldDiv.classList.add('field-div');
      const label: HTMLLabelElement = document.createElement('label');
      label.setAttribute('id', field);
      label.setAttribute('for', 'field-checkbox-' + field);
      const checkbox: HTMLInputElement = document.createElement('input');
      checkbox.setAttribute('type', 'checkbox');
      checkbox.setAttribute('name', 'field');
      checkbox.setAttribute('value', field);
      checkbox.setAttribute('id', 'field-checkbox-' + field);
      checkbox.checked = true;
      label.innerHTML = label.innerHTML + field;
      fieldDiv.appendChild(checkbox);
      fieldDiv.appendChild(label);
      fieldsContainer.appendChild(fieldDiv);
    }
    /*const fieldOptionIterate = document.createElement('option');
    fieldOptionIterate.setAttribute('id', 'field-option-iterate-' + field);
    fieldOptionIterate.setAttribute('value', field);
    fieldOptionIterate.textContent = field;
    fieldsSelectorIterate.appendChild(fieldOptionIterate);
    const fieldOptionSort = document.createElement('option');
    fieldOptionSort.setAttribute('id', 'field-option-sort-' + field);
    fieldOptionSort.setAttribute('value', field);
    fieldOptionSort.textContent = field;
    fieldSelectorSort.appendChild(fieldOptionSort);
    const fieldOptionFilter = document.createElement('option');
    fieldOptionFilter.setAttribute('id', 'field-option-filter-' + field);
    fieldOptionFilter.setAttribute('value', field);
    fieldOptionFilter.textContent = field;
    fieldSelectorFilter.appendChild(fieldOptionFilter);*/
  });
}

/**
 * This function removes fields from the sidebar.
 *
 * @param fields an array of the names of fields to remove
 */
export function removeFieldsFromSidebar(fields: Array<string>): void {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  fields.forEach((field) => {
    const label = document.getElementById(field) as HTMLElement;
    const fieldDiv = label.parentNode;
    if (fieldDiv) {
      fieldsContainer.removeChild(fieldDiv);
    }
  });
}

/**
 * This function updates the fields section according to the change in
 * fields of one document.
 */
export async function updateFields(transactionID: number | undefined, startId?: Value): Promise<void> {
  //get the new set of documents
  const collectionName = getActiveCollectionName();
  let documents: Array<Array<Field>> | void;
  if (startId === undefined) {
    documents = await switchPage(true, true, transactionID);
  } else {
    documents = await fetchPage(collectionName, startId, PAGE_SIZE, true, true, transactionID);
  }
  if (documents) {
    const newFields = getFieldNamesFromDocuments(documents);
    const newFieldsSet = new Set<string>();
    newFields.forEach((fieldName) => {
      newFieldsSet.add(fieldName);
    });
    const oldVisibleFields = getVisibleFields();
    const newVisibleFields = new Array<string>();
    oldVisibleFields.forEach((fieldName) => {
      if (newFieldsSet.has(fieldName)) newVisibleFields.push(fieldName);
    });

    const collectionSelector1 = document.getElementById('join-collection-selector-1') as HTMLSelectElement;
    if (collectionSelector1.value === collectionName)
      await handleCollectionSelectorChange(
        'join-collection-selector-1',
        'field-selector-join-1',
        newFields,
        transactionID,
      );
    const collectionSelector2 = document.getElementById('join-collection-selector-2') as HTMLSelectElement;
    if (collectionSelector2.value === collectionName)
      await handleCollectionSelectorChange(
        'join-collection-selector-2',
        'field-selector-join-2',
        newFields,
        transactionID,
      );
    const collectionSelector3 = document.getElementById('group-collection-selector') as HTMLSelectElement;
    if (collectionSelector3.value === collectionName) {
      await handleCollectionSelectorChange(
        'group-collection-selector',
        'field-selector-group-1',
        newFields,
        transactionID,
      );
      await handleCollectionSelectorChange(
        'group-collection-selector',
        'field-selector-group-2',
        newFields,
        transactionID,
      );
    }
    populateFields(newFields);
    checkFieldBoxes(newVisibleFields);
    populateHeader();
    populateDocuments(documents, transactionID);
  }
}

/**
 * This function populates the header of the documents
 * with the names of all visible fields.
 *  */
export function populateHeader(fields?: string[]): void {
  const documentHeader = document.getElementById('document-header') as HTMLElement;
  documentHeader.innerHTML = '';
  if (fields === undefined) {
    fields = getVisibleFields();
  }
  fields.forEach((field) => {
    documentHeader.innerHTML += '<span class="field">' + field + '</span>';
  });
  if (state.mode !== 'join') {
    documentHeader.innerHTML += '<span class="dummy-span"></span>';
  }
}

export function populateHeaderWithFields(fields: Array<string>) {
  const documentHeader = document.getElementById('document-header') as HTMLElement;
  documentHeader.innerHTML = '';
  fields.forEach((field) => {
    documentHeader.innerHTML += '<span class="field">' + field + '</span>';
  });
}

/**
 * This function populates the middle section to contain documents
 * of a collection. It also adds a button to add a new document.
 *
 * @param documents this is the array of documents
 *  */
export function populateDocuments(documents: Array<Array<Field>>, transactionID: number | undefined): void {
  const documentList = document.getElementById('document-list') as HTMLDivElement;
  const addDocumentDiv = document.getElementById('add-document-div') as HTMLDivElement;
  documentList.innerHTML = '';
  addDocumentDiv.innerHTML = '';
  documents.forEach((doc) => {
    populateDocument(documentList, doc, false, transactionID);
  });
  const addDoc = document.createElement('button');
  addDoc.classList.add('btn', 'btn-black');
  addDoc.textContent = 'Add document...';
  addDoc.addEventListener('mousedown', () => {
    openPopup();
    populateAddDocument(transactionID);
  });
  addDocumentDiv.appendChild(addDoc);

  populateNextPrevious();
}

/**
 * This function populates one document in the middle section.
 * It adds all the visible field values of the document to the middle
 * and adds an edit document button and a delete document button.
 *
 * @param documentList a list for all documents
 * @param doc the document
 */
export function populateDocument(
  documentList: HTMLDivElement,
  doc: Array<Field>,
  iterating: boolean = false,
  transactionID: number | undefined,
  fields?: string[],
): void {
  const div = document.createElement('div');
  div.className = 'document';
  if (fields === undefined) {
    fields = getVisibleFields();
  }
  fields.forEach((fieldName) => {
    let documentHasField = false;
    doc.forEach((field) => {
      if (field.name === fieldName) {
        const span = document.createElement('span');
        span.classList.add('field-value');
        span.id = 'field-value-' + fieldName;
        updateValueSpan(span, field.value);
        div.appendChild(span);
        documentHasField = true;
      }
    });
    if (!documentHasField) {
      const span = document.createElement('span');
      span.classList.add('field-value');
      span.id = 'field-value-' + fieldName;
      span.setAttribute('empty', 'true');
      div.appendChild(span);
    }
  });
  const buttonsDiv = document.createElement('div');
  populateDocumentButtons(doc, div, buttonsDiv, documentList, iterating, transactionID);
  documentList.appendChild(div);
}

/**
 * This function populates the documentsin the table
 * but doesnt care about what fields are visible, it populates
 * them with a given fields array. It also doesnt add a delete
 * edit button for the documents. This function is used to
 * show collections that are immutable.
 *
 * @param documentList The htmlelement in which the documents go
 * @param docs an array of documents
 * @param fields an array of fields the documents should be populated with
 */
export function populateDocumentsWithAllFields(
  documentList: HTMLDivElement,
  docs: Array<Array<Field>>,
  fields: Array<string>,
) {
  documentList.innerHTML = '';
  const addDocumentDiv = document.getElementById('add-document-div') as HTMLDivElement;
  addDocumentDiv.innerHTML = '';
  docs.forEach((doc) => {
    const div = document.createElement('div');
    div.className = 'document';
    fields.forEach((fieldName) => {
      let documentHasField = false;
      doc.forEach((field) => {
        if (field.name === fieldName) {
          const span = document.createElement('span');
          span.classList.add('field-value');
          span.id = 'field-value-' + fieldName;
          div.appendChild(span);
          updateValueSpan(div.children[div.children.length - 1], field.value);
          documentHasField = true;
        }
      });
      if (!documentHasField) {
        const span = document.createElement('span');
        span.classList.add('field-value');
        span.id = 'field-value-' + fieldName;
        span.setAttribute('empty', 'true');
        div.appendChild(span);
      }
    });
    documentList.append(div);
  });
}

/**
 * This function updates the value of 1 field
 * @param valSpan the value container
 * @param newVal the new Value
 */
function updateValueSpan(valSpan: Element, newVal: Value): void {
  while (valSpan?.childNodes?.length) valSpan.removeChild(valSpan.childNodes[0]); // clear contents
  if (typeof newVal === 'string' && newVal[0] === '!') {
    const img = document.createElement('img');
    img.classList.add('field-image');
    img.src = 'data:image;base64,' + newVal.slice(1);
    valSpan.appendChild(img);
    img.onmousedown = () => {
      const a = document.createElement('a');
      a.href = img.src;
      a.download = 'Untitled';
      a.click();
    };
  } else valSpan.textContent = newVal.toString(); // insert new contents
}

/**
 * This function updates the field of one document
 * on the website.
 *
 * @param docDiv the container the document lives in
 * @param newDoc the new document containing the new values
 */
function updateDocumentFields(docDiv: HTMLDivElement, newDoc: Array<Field>, transactionID: number | undefined): void {
  Array.from(docDiv.getElementsByClassName('field-value')).forEach((span) => {
    let key = span.getAttribute('id');
    if (key && key !== 'field-value-id') {
      key = key.slice(12, key.length);
      let newValue: Value = '';
      newDoc.forEach((field) => {
        if (field.name === key) newValue = field.value;
      });
      if (span.getAttribute('empty') === 'true') span.removeAttribute('empty');
      updateValueSpan(span, newValue);
    }
  });
  const buttonsDiv = docDiv.getElementsByTagName('div')[0];
  const documentList = document.getElementById('document-list') as HTMLDivElement;
  populateDocumentButtons(newDoc, docDiv, buttonsDiv, documentList, false, transactionID);
}

/**
 * This function populates the popup when the user clicks
 * on the button to add a collection. The popup after consists of a
 * title, a close button, a text field to input the name of the new
 * collection and a save changes button.
 */
export function populateAddCollection(transactionID: number | undefined): void {
  populatePopupHeader('Add New Collection');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;

  popupBody.innerHTML = `
    <div class="collection-name">
      <label for="collection-name-input-box" style="align-self: center">Name:</label>
      <input
        autofocus class='form-control'
        style="width: 100%; margin: 5px; padding: 5px"

        type="text"
        placeholder="enter collection name"
        id="collection-name-input-box"
      />
    </div>
    <button class="btn btn-black popup-button" id="make-collection-button">Make Collection</button>
  `;

  const nameInput = document.getElementById('collection-name-input-box') as HTMLInputElement;
  const makeCollectionButton = document.getElementById('make-collection-button') as HTMLButtonElement;

  makeCollectionButton.addEventListener('click', () => {
    void (async () => {
      const colName = nameInput.value;
      const collectionNames = await fetchCollectionAccessAfterAddingCollection(colName, transactionID); // returns all collection names after adding the new collection
      if (collectionNames) {
        const oldSelectedColName = getSelectedCollectionName();
        const oldActiveColName = getActiveCollectionName();
        await populateCollections(collectionNames, transactionID);
        selectCollection(oldSelectedColName);
        signalChange();
        closePopup();
        activateCollection(oldActiveColName);
      }
    })();
  });
}

/**
 * Function to make the file upload button.
 *
 * @param btn delete field button
 * @param valIn field value input
 * @returns div with all the buttons
 */
function modifyDeleteFieldButtonForFileUpload(btn: HTMLElement, valIn: HTMLInputElement): HTMLElement {
  const buttonsDiv = document.createElement('div');
  buttonsDiv.classList.add('field-edit-input-buttons-box');
  const fileinputDiv = document.createElement('div');
  fileinputDiv.classList.add('flex-row-center');
  function updateFileInputDiv(div: HTMLElement, val: Value) {
    while (div.childNodes.length > 1) div.removeChild(div.childNodes[div.childNodes.length - 1]);
    if (typeof val === 'string' && val[0] === '!') {
      const img = document.createElement('img');
      img.classList.add('field-edit-image-preview');
      img.src = 'data:image;base64,' + val.slice(1);
      img.onmousedown = () => {
        const a = document.createElement('a');
        a.href = img.src;
        a.download = 'Untitled';
        a.click();
      };
      div.appendChild(img);
    }
  }
  valIn.onchange = () => updateFileInputDiv(fileinputDiv, valIn.value);
  const fileInputLabel = document.createElement('label');
  const fileInputButton = document.createElement('input');
  fileInputButton.type = 'file';
  fileInputButton.classList.add('small-button');
  fileInputButton.style.display = 'none';
  fileInputLabel.innerHTML = '<img class="small-button" src="images/upload.svg" id="upload-icon">';
  fileInputButton.onchange = () => {
    if (fileInputButton.files?.length) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const url = reader.result as string;
        const ss = ';base64,';
        const start = url.indexOf(ss);
        valIn.value = '!' + url.substring(start + ss.length);
        updateFileInputDiv(fileinputDiv, valIn.value);
      };
      reader.readAsDataURL(fileInputButton.files[0]);
    }
  };
  fileInputLabel.appendChild(fileInputButton);
  fileinputDiv.appendChild(fileInputLabel);
  updateFileInputDiv(fileinputDiv, valIn.value);

  buttonsDiv.appendChild(fileinputDiv);
  buttonsDiv.appendChild(btn);
  return buttonsDiv;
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
export function populateEditDocument(
  doc: Array<Field>,
  docDiv: HTMLDivElement,
  iterating: boolean = false,
  transactionID: number | undefined,
): void {
  populatePopupHeader('Edit Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';
  const documentId = getIdValueOfDocument(doc);
  const deletedFields = new Array<string>();
  const setOfFieldNames = new Set<string>();

  doc.forEach((field) => {
    if (field.name !== 'id') {
      const editField = document.createElement('div');
      editField.classList.add('edit-field');
      const label = document.createElement('label');
      label.textContent = field.name + ':';
      label.setAttribute('for', 'field-edit-input-box-' + field.name);
      const fieldInput = document.createElement('input');
      fieldInput.type = 'text';
      fieldInput.value = field.value.toString();
      fieldInput.classList.add('field-edit-input-box');
      fieldInput.setAttribute('id', 'field-edit-input-box-' + field.name);

      editField.appendChild(label);
      editField.appendChild(fieldInput);

      const deleteFieldButton = document.createElement('button');
      deleteFieldButton.classList.add('small-button');
      deleteFieldButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
      deleteFieldButton.addEventListener('mousedown', () => {
        const fieldName = field.name;
        deletedFields.push(fieldName);
        popupBody.removeChild(editField);
      });
      editField.appendChild(modifyDeleteFieldButtonForFileUpload(deleteFieldButton, fieldInput));
      popupBody.appendChild(editField);
      setOfFieldNames.add(field.name);
    }
  });

  const addFieldButton = document.createElement('button');
  addFieldButton.classList.add('popup-button');
  addFieldButton.textContent = 'Add New Field';

  function addField(name = '') {
    const addField = document.createElement('div');
    addField.classList.add('add-field');
    const fieldNameInput = document.createElement('input');
    fieldNameInput.type = 'text';
    fieldNameInput.value = name;
    fieldNameInput.placeholder = 'enter field name';
    fieldNameInput.classList.add('add-field-name-input-box');
    fieldNameInput.name = 'add-field-name-input-box';
    const fieldValueInput = document.createElement('input');
    fieldValueInput.type = 'text';
    fieldValueInput.placeholder = 'enter field value';
    fieldValueInput.classList.add('add-field-value-input-box');
    fieldValueInput.name = 'add-field-name-input-box';
    const deleteFieldButton = document.createElement('button');
    deleteFieldButton.classList.add('small-button');
    deleteFieldButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
    deleteFieldButton.addEventListener('mousedown', () => {
      popupBody.removeChild(addField);
    });
    addField.appendChild(fieldNameInput);
    addField.appendChild(fieldValueInput);
    addField.appendChild(modifyDeleteFieldButtonForFileUpload(deleteFieldButton, fieldValueInput));
    popupBody.insertBefore(addField, addFieldButton);
  }

  addFieldButton.addEventListener('mousedown', () => addField());
  popupBody.appendChild(addFieldButton);

  getVisibleFields().forEach((v) => {
    if (v !== 'id' && !setOfFieldNames.has(v)) {
      addField(v);
      setOfFieldNames.add(v);
    }
  });

  const applyChangesButton = document.createElement('button') as HTMLInputElement;
  applyChangesButton.classList.add('popup-button');
  applyChangesButton.textContent = 'Change Fields';
  applyChangesButton.addEventListener('mousedown', () => {
    void (async () => {
      const collectionName = getActiveCollectionName();
      for (const fieldName of deletedFields) {
        await fetchDeleteField(documentId, collectionName, fieldName, transactionID);
      }
      const newDocExistingFields = await getNewFieldValuesFromExistingFieldsAndFetch(doc, transactionID);
      const newDocUnexistingFields = await getNewFieldValuesFromNewFieldsAndFetch(documentId, transactionID);
      const newDoc = newDocExistingFields.concat(newDocUnexistingFields);
      updateDocumentFields(docDiv, newDoc, transactionID);
      signalChange();
      if (!iterating) {
        await updateFields(transactionID);
      }
      closePopup();
    })();
  });
  popupBody.appendChild(applyChangesButton);
}

export function populateEditCollection(colName: string, li: HTMLElement, transactionID: number | undefined) {
  populatePopupHeader('Rename Collection');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';
  const collectionNameDiv = document.createElement('div');
  collectionNameDiv.classList.add('collection-name');
  const labelName = document.createElement('label');
  labelName.textContent = 'Name:';
  labelName.setAttribute('for', 'collection-name-input-box');
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.value = colName;
  nameInput.setAttribute('id', 'collection-name-input-box');
  collectionNameDiv.appendChild(labelName);
  collectionNameDiv.appendChild(nameInput);
  popupBody.appendChild(collectionNameDiv);

  const makeCollectionButton = document.createElement('button');
  makeCollectionButton.classList.add('popup-button');
  makeCollectionButton.textContent = 'Rename Collection';
  makeCollectionButton.addEventListener('mousedown', () => {
    void (async () => {
      const newColName = nameInput.value;
      if (newColName === '') {
        return;
      }
      const newColNameOrVoid = await fetchRenameCollection(colName, newColName, transactionID);
      if (newColNameOrVoid) {
        const oldSelectedColName = getSelectedCollectionName();
        const colHTMLEl = document.getElementById('collections') as HTMLUListElement;
        colHTMLEl.removeChild(li);
        populateCollection(newColNameOrVoid, transactionID);
        if (oldSelectedColName === colName) {
          selectCollection(newColNameOrVoid);
        }
        signalChange();
        closePopup();
      }
    })();
  });
  popupBody.appendChild(makeCollectionButton);
  openPopup();
}

/**
 * This function populates the header of the popup.
 * The header will consist of a title and a close button.
 *
 * @param titleString the string to be chosen as title
 */
export function populatePopupHeader(titleString: string): void {
  const popupHeader = document.getElementById('popup-header') as HTMLDivElement;
  popupHeader.innerHTML = '';
  //add title
  const title = document.createElement('h4');
  title.textContent = titleString;
  popupHeader.appendChild(title);
  //add close button
  const closePopupButton = document.createElement('button') as HTMLInputElement;
  closePopupButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
  closePopupButton.classList.add('small-button');
  closePopupButton.addEventListener('mousedown', () => {
    closePopup();
  });
  popupHeader.appendChild(closePopupButton);
}

/**
 * This function populates the header of the popup for messaging the user.
 * The header will consist of a title and a close button.
 *
 * @param titleString the string to be chosen as title
 */
export function populateMessagePopupHeader(titleString: string, cb?: () => void): void {
  const popupHeader = document.getElementById('popup-header-2') as HTMLDivElement;
  popupHeader.innerHTML = '';
  //add title
  const title = document.createElement('h4');
  title.textContent = titleString;
  popupHeader.appendChild(title);
  //add close button
  const closePopupButton = document.createElement('button') as HTMLInputElement;
  closePopupButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
  closePopupButton.classList.add('small-button');
  closePopupButton.addEventListener('mousedown', () => {
    if (cb) {
      cb();
    }
    closeMessagePopup();
  });
  popupHeader.appendChild(closePopupButton);
}

/**
 * This function populates the body of the popup for messaging the user with a simpel
 * string message
 * @param message message to be shown
 */
export function populateMessagePopupBody(message: string): void {
  const popupBody = document.getElementById('popup-body-2') as HTMLDivElement;
  popupBody.innerHTML = '';
  popupBody.innerHTML = '<span>' + message + '</span>';
}

/**
 * This function populates the entire popup with a simple string
 * message for the popup title and for the popup body
 * @param title title to be shown
 * @param body body message to be shown
 */
export function AlertUser(title: string, body: string, cb?: () => void): void {
  populateMessagePopupHeader(title, cb);
  populateMessagePopupBody(body);
  openMessagePopup();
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
export function populateDocumentButtons(
  doc: Array<Field>,
  docDiv: HTMLDivElement,
  buttonsDiv: HTMLDivElement,
  documentList: HTMLDivElement,
  iterating: boolean = false,
  transactionID: number | undefined,
): void {
  buttonsDiv.innerHTML = '';
  const editDoc = document.createElement('button');
  editDoc.classList.add('small-button');
  editDoc.innerHTML = '<img src="images/modify.svg" id="edit-icon">';
  editDoc.addEventListener('mousedown', () => {
    openPopup();
    populateEditDocument(doc, docDiv, iterating, transactionID);
  });
  buttonsDiv.appendChild(editDoc);
  buttonsDiv.classList.add('document-button-container');

  const deleteDoc = document.createElement('button');
  deleteDoc.classList.add('small-button');
  deleteDoc.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
  deleteDoc.addEventListener('mousedown', () => {
    void (async () => {
      documentList.removeChild(docDiv);
      signalChange();
      await fetchDeleteDocument(getIdValueOfDocument(doc), getActiveCollectionName(), transactionID);
      if (!iterating) {
        await updateFields(transactionID);
      }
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
export function populateAddDocument(transactionID: number | undefined): void {
  populatePopupHeader('Add Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';

  const idFieldDiv = document.createElement('div');
  idFieldDiv.classList.add('add-field-id');
  const label = document.createElement('label');
  label.textContent = 'id:';
  label.setAttribute('for', 'add-doc-id-input-box');
  const fieldInput = document.createElement('input');
  fieldInput.type = 'text';
  fieldInput.placeholder = 'document ID';
  fieldInput.classList.add('field-edit-input-box');
  fieldInput.setAttribute('id', 'add-doc-id-input-box');
  idFieldDiv.appendChild(label);
  idFieldDiv.appendChild(fieldInput);

  const addFieldButton = document.createElement('button');
  addFieldButton.classList.add('popup-button');
  addFieldButton.textContent = 'Add New Field';
  function addField(name = '') {
    const addField = document.createElement('div');
    addField.classList.add('add-field');
    const fieldNameInput = document.createElement('input');
    fieldNameInput.type = 'text';
    fieldNameInput.value = name;
    fieldNameInput.placeholder = 'enter field name';
    fieldNameInput.classList.add('add-field-name-input-box');
    fieldNameInput.name = 'add-field-name-input-box';
    const fieldValueInput = document.createElement('input');
    fieldValueInput.type = 'text';
    fieldValueInput.placeholder = 'enter field value';
    fieldValueInput.classList.add('add-field-value-input-box');
    fieldValueInput.name = 'add-field-name-input-box';
    const deleteFieldButton = document.createElement('button');
    deleteFieldButton.classList.add('small-button');
    deleteFieldButton.innerHTML = '<img src="images/delete.svg" id="delete-icon">';
    deleteFieldButton.addEventListener('mousedown', () => {
      popupBody.removeChild(addField);
    });
    addField.appendChild(fieldNameInput);
    addField.appendChild(fieldValueInput);
    addField.appendChild(modifyDeleteFieldButtonForFileUpload(deleteFieldButton, fieldValueInput));
    popupBody.insertBefore(addField, addFieldButton);
  }
  addFieldButton.addEventListener('mousedown', () => addField());

  const makeDocButton = document.createElement('button');
  makeDocButton.classList.add('popup-button');
  makeDocButton.textContent = 'Make Document';
  makeDocButton.addEventListener('mousedown', () => {
    void (async () => {
      const array = Array.from(popupBody.getElementsByClassName('add-field'));
      const doc = new Array<Field>();
      for (const div of array) {
        const fieldNameInput = div.getElementsByTagName('input')[0];
        const fieldName = fieldNameInput.value;
        const fieldValueInput = div.getElementsByTagName('input')[1];
        const fieldValueString = fieldValueInput.value;
        if (!(fieldValueString === '')) {
          const field = fieldStringToValue(fieldName, fieldValueString);
          doc.push(field);
        }
      }
      const collectionName = getActiveCollectionName();
      const documentId = idFieldStringToStringOrNumber(fieldInput.value);
      doc.push({ name: 'id', value: documentId });
      const docOrVoid = await fetchAddDocument(doc, collectionName, transactionID);
      if (docOrVoid) {
        const documentList = document.getElementById('document-list') as HTMLDivElement;
        populateDocument(documentList, docOrVoid, false, transactionID);
        await updateFields(transactionID, documentId);
        signalChange();
        closePopup();
        activateCollection(collectionName);
      }
    })();
  });
  popupBody.appendChild(idFieldDiv);
  popupBody.appendChild(addFieldButton);
  popupBody.appendChild(makeDocButton);

  getVisibleFields().forEach((v) => {
    if (v !== 'id') addField(v);
  }); // premake fields
}

/**
 * This function updates the documents and the fields when a user clicks on
 * the load button for one of the collections. It also disables the load button
 *
 * @param element this is the button of the collection
 * which was clicked
 * @param documents these are the documents of that collection
 * @param fields these are the fields that the user want to see
 *  */
export function handleCollectionClick(
  documents: Array<Array<Field>>,
  fields: string[],
  transactionID: number | undefined,
): void {
  populateFields(fields);
  updateView(documents, transactionID);

  const loadCollectionButton = document.getElementById('load-collection') as HTMLButtonElement;
  loadCollectionButton.disabled = true;
}

/**
 * This function handles things when the user starts an iterator
 * request. It fetches the starting document and sets the document table
 * up so that the user can press next (for the rest of the iteration).
 */
export async function handleIterateClick(transactionID: number | undefined) {
  //make request to server
  const colName = getSelectedCollectionName();
  const fieldsSelectorIterate = document.getElementById('field-selector-iterate') as HTMLInputElement;
  const fieldName = fieldsSelectorIterate.value;
  const ADSelectorIterate = document.getElementById('a-d-iterate') as HTMLSelectElement;
  const AD = ADSelectorIterate.value;
  let sortOrder = true;
  if (AD === 'ascending') {
    sortOrder = true;
  } else {
    sortOrder = false;
  }
  const startValueInputBox = document.getElementById('iterate-start-value-input-box') as HTMLInputElement;
  const startValue = stringToValue(startValueInputBox.value);
  const doc = await fetchStartIterator(colName, startValue, fieldName, sortOrder, transactionID);
  if (doc) {
    //first clear table
    const fields = getFieldNamesFromDocuments([doc]);
    const documentList = document.getElementById('document-list') as HTMLDivElement;
    documentList.innerHTML = '';
    const addDocButtonDiv = document.getElementById('add-document-div') as HTMLDivElement;
    addDocButtonDiv.innerHTML = '';
    clearPageDiv();
    populateHeader(fields);
    populateDocument(documentList, doc, true, transactionID, fields);
    const fieldsDiv = document.getElementById('fields') as HTMLDivElement;
    fieldsDiv.innerHTML = '';
    //add next button
    const nextButton = document.createElement('button');
    nextButton.setAttribute('id', 'next-button');
    nextButton.textContent = 'Next';
    nextButton.addEventListener('mousedown', () => {
      void (async () => {
        const doc = await fetchNextIterator(transactionID);
        if (doc) {
          const fields = getFieldNamesFromDocuments([doc]);
          populateHeader(fields);
          documentList.innerHTML = '';
          populateDocument(documentList, doc, true, transactionID, fields);
          const fieldsDiv = document.getElementById('fields') as HTMLDivElement;
          fieldsDiv.innerHTML = '';
        } else {
          documentList.innerHTML = '';
          addDocButtonDiv.innerHTML = '';
          const documentHeader = document.getElementById('document-header') as HTMLDivElement;
          documentHeader.innerHTML = '';
        }
      })();
    });
    addDocButtonDiv.appendChild(nextButton);
  }
}

/**
 * This function populates the document table with the right sorted
 * list based on user inputs from the sidebar sort menu.
 */
export async function handleSortClick(transactionID: number | undefined) {
  const colName = getActiveCollectionName();
  const fieldsSelectorSort = document.getElementById('field-selector-sort') as HTMLInputElement;
  const fieldName = fieldsSelectorSort.value;
  checkFieldBox(fieldName);
  const ADSelectorSort = document.getElementById('a-d-sort') as HTMLSelectElement;
  const AD = ADSelectorSort.value;
  let sortOrder = true;
  let startId: Value;
  let startValue: Value;
  if (AD === 'ascending') {
    sortOrder = true;
    startId = false;
    startValue = false;
  } else {
    sortOrder = false;
    startId = '\uFFFF';
    startValue = '\uFFFF';
  }
  state.mode = 'sort';
  sortArgs.fieldName = fieldName;
  sortArgs.sortOrder = sortOrder;
  const docs = await fetchSortedPage(
    colName,
    fieldName,
    startId,
    startValue,
    PAGE_SIZE,
    true,
    sortOrder,
    transactionID,
  );
  if (docs) {
    const fields = getFieldNamesFromDocuments(docs);
    populateFields(fields);
    populateDocuments(docs, transactionID);
    populateHeader();
  }
}

/**
 * This function populates the document table with the right filtered
 * list based on user inputs from the sidebar filter menu.
 */
export async function handleFilterClick(transactionID: number | undefined) {
  const colName = getActiveCollectionName();
  const fieldsSelectorFilter = document.getElementById('field-selector-filter') as HTMLInputElement;
  const fieldName = fieldsSelectorFilter.value;
  checkFieldBox(fieldName);
  const startValueInputBox = document.getElementById('filter-start-value-input-box') as HTMLInputElement;
  const startValue = stringToValue(startValueInputBox.value);
  const endValueInputBox = document.getElementById('filter-end-value-input-box') as HTMLInputElement;
  const endValue = stringToValue(endValueInputBox.value);

  state.mode = 'filter';
  filterArgs.fieldName = fieldName;
  filterArgs.startValue = startValue;
  filterArgs.endValue = endValue;

  const docs = await fetchFilteredPage(
    colName,
    fieldName,
    false,
    startValue,
    PAGE_SIZE,
    true,
    true,
    endValue,
    startValue,
    transactionID,
  );
  if (docs) {
    const fields = getFieldNamesFromDocuments(docs);
    populateFields(fields);
    populateDocuments(docs, transactionID);
    populateHeader();
  }
}

/**
 * This function changes the fields of the field selectors for the join menu.
 * When a different collection is pressed, different fields must be shown in the
 * field selector.
 * @param idColSel id of the collection selector
 * @param idFieldSel id of the corresponding field selector
 * @param fields the fields that the user wants to add to the field selector.
 * if left empty a fetch will happen to get fields (which is bad complexity).
 */
export async function handleCollectionSelectorChange(
  idColSel: string,
  idFieldSel: string,
  fields: Array<string> | undefined = undefined,
  transactionID: number | undefined,
) {
  if (fields) {
    const fieldSelector = document.getElementById(idFieldSel) as HTMLSelectElement;
    fieldSelector.innerHTML = '';
    fields.forEach((fieldName) => {
      const fieldOption = document.createElement('option');
      fieldOption.textContent = fieldName;
      fieldOption.setAttribute('id', idFieldSel + '-' + fieldName);
      fieldOption.setAttribute('value', fieldName);
      fieldSelector.appendChild(fieldOption);
    });
  } else {
    const collectionSelector = document.getElementById(idColSel) as HTMLSelectElement;
    const colName = collectionSelector.value;
    const docs = await fetchDocumentsFromCollection(colName, transactionID);
    if (docs) {
      const fields = getFieldNamesFromDocuments(docs);
      const fieldSelector = document.getElementById(idFieldSel) as HTMLSelectElement;
      fieldSelector.innerHTML = '';
      fields.forEach((fieldName) => {
        const fieldOption = document.createElement('option');
        fieldOption.textContent = fieldName;
        fieldOption.setAttribute('id', idFieldSel + '-' + fieldName);
        fieldOption.setAttribute('value', fieldName);
        fieldSelector.appendChild(fieldOption);
      });
    }
  }
}

/**
 * This function populates the document table with the right joined
 * documents based on user inputs from the sidebar join menu.
 */
export async function handleJoinClick(transactionID: number | undefined) {
  const collectionSelector1 = document.getElementById('join-collection-selector-1') as HTMLSelectElement;
  const collectionSelector2 = document.getElementById('join-collection-selector-2') as HTMLSelectElement;
  const colName1 = collectionSelector1.value;
  const colName2 = collectionSelector2.value;
  const fieldSelector1 = document.getElementById('field-selector-join-1') as HTMLInputElement;
  const fieldSelector2 = document.getElementById('field-selector-join-2') as HTMLInputElement;
  const fieldName1 = fieldSelector1.value;
  const fieldName2 = fieldSelector2.value;

  state.mode = 'join';
  joinArgs.collectionName1 = colName1;
  joinArgs.collectionName2 = colName2;
  joinArgs.fieldName1 = fieldName1;
  joinArgs.fieldName2 = fieldName2;

  const docs = await fetchJoinedPage(
    colName1,
    colName2,
    fieldName1,
    fieldName2,
    false,
    false,
    false,
    false,
    PAGE_SIZE,
    true,
    true,
    transactionID,
  );
  if (docs) {
    const documentList = document.getElementById('document-list') as HTMLDivElement;
    documentList.innerHTML = '';
    const fieldNames = getFieldNamesFromDocuments(docs);
    populateHeaderWithFields(fieldNames);
    populateDocumentsWithAllFields(documentList, docs, fieldNames);
    populateNextPrevious();
  }
}

export async function handleGroupClick(transactionID: number | undefined) {
  const collectionSelector = document.getElementById('group-collection-selector') as HTMLSelectElement;
  const colName = collectionSelector.value;
  const fieldSelector1 = document.getElementById('field-selector-group-1') as HTMLInputElement;
  const fieldName1 = fieldSelector1.value;
  const fieldSelector2 = document.getElementById('field-selector-group-2') as HTMLInputElement;
  const fieldName2 = fieldSelector2.value;
  const operatorSelectBox = document.getElementById('operator-selector') as HTMLSelectElement;
  const operator = operatorSelectBox.value;
  if (fieldName1 === fieldName2) {
    AlertUser('Message', 'Cannot group and operate on the same field');
  } else if (!(operator === 'MIN' || operator === 'MAX' || operator === 'SUM' || operator === 'COUNT')) {
    AlertUser('Message', 'Unidentified operator');
  } else {
    const docs = await fetchGroup(colName, fieldName1, fieldName2, operator, transactionID);
    if (docs) {
      const documentList = document.getElementById('document-list') as HTMLDivElement;
      documentList.innerHTML = '';
      const fieldNames = getFieldNamesFromDocuments(docs);
      populateHeaderWithFields(fieldNames);
      populateDocumentsWithAllFields(documentList, docs, fieldNames);
    }
  }
}

/**
 * This function updates the document header and document list.
 *
 * @param currentCollectionDocs the documents of the current collection
 * @param pageNumber the number of the page
 *  */
export function updateView(currentCollectionDocs: Array<Array<Field>>, transactionID: number | undefined): void {
  if (state.mode === 'join') {
    const fields = getFieldNamesFromDocuments(currentCollectionDocs);
    populateHeader(fields);
    const documentList = document.getElementById('document-list') as HTMLDivElement;
    populateDocumentsWithAllFields(documentList, currentCollectionDocs, fields);
  } else {
    populateHeader();
    populateDocuments(currentCollectionDocs, transactionID);
  }
}

/**
 * This function opens the popup for functionality
 */
export function openPopup() {
  const overlay = document.getElementById('overlay-1') as HTMLDivElement;
  overlay.removeAttribute('view');
}

/**
 * This function closes the popup for functionality
 */
export function closePopup() {
  const overlay = document.getElementById('overlay-1') as HTMLDivElement;
  overlay.setAttribute('view', 'hidden');
  //handleTransactionButtonInitialisation().catch((e: Error) => AlertUser('Error', e.toString()));
}

/**
 * This function opens the popup for messages to user
 */
export function openMessagePopup() {
  const overlay = document.getElementById('overlay-2') as HTMLDivElement;
  overlay.removeAttribute('view');
}

/**
 * This function closes the popup for messages to user
 */
export function closeMessagePopup() {
  const overlay = document.getElementById('overlay-2') as HTMLDivElement;
  overlay.setAttribute('view', 'hidden');
}

/**
 * This function checks the field boxes that have the
 * names given.
 *
 * @param fields an array containing all  the field boxes
 * that should be checked.
 */
export function checkFieldBoxes(fields: Array<string>): void {
  const setOfFields = new Set<string>();
  fields.forEach((fieldName) => setOfFields.add(fieldName));
  const fieldsContainer = document.getElementById('fields') as HTMLDivElement;
  Array.from(fieldsContainer.getElementsByTagName('div')).forEach((div) => {
    const label = div.getElementsByTagName('label')[0];
    const temp = label.getAttribute('id');
    const id = temp ? temp : '';
    if (setOfFields.has(id)) {
      const inputBox = div.getElementsByTagName('input')[0];
      inputBox.checked = true;
    }
  });
}

/**
 * This function checks the checkbox of one field in the field section.
 * @param field the name of the to be checked field
 */
export function checkFieldBox(field: string): void {
  const fieldsContainer = document.getElementById('fields') as HTMLDivElement;
  Array.from(fieldsContainer.getElementsByTagName('div')).forEach((div) => {
    const label = div.getElementsByTagName('label')[0];
    const temp = label.getAttribute('id');
    const id = temp ? temp : '';
    if (id === field) {
      const inputBox = div.getElementsByTagName('input')[0];
      inputBox.checked = true;
    }
  });
}

/**
 * This function looks at how the state of the html is right now
 * to determine the arguments of a fetchPage call automatically
 * to make next and previous page calls easy.
 *
 * TO DO: fix fields with images
 * (if last document has a field with an image, the first page gets loaded again)
 *
 * @param same decides if the current page is fetched
 * @param next decides if the next (true) or previous (false) page is fetched
 * note that this parameter does nothing if same parameter is true;
 */
export async function switchPage(
  same: boolean,
  next: boolean,
  transactionID: number | undefined,
): Promise<Array<Array<Field>> | void> {
  const colName = getActiveCollectionName();
  let documents: Array<Array<Field>> | void = undefined;
  let startIdPage: Value | undefined;
  let startValuePage: Value | undefined;
  let sortOrder: boolean;
  let inclusive: boolean;
  if (state.mode === 'default') {
    //get first document of cursor/page and sorting order
    if (same) {
      [startIdPage] = getFirstDocIdAndValue();
      sortOrder = true;
      inclusive = true;
    } else {
      if (next) [startIdPage] = getLastDocIdAndValue();
      else [startIdPage] = getFirstDocIdAndValue();
      if (next) sortOrder = true;
      else sortOrder = false;
      inclusive = false;
    }
    if (startIdPage === undefined) startIdPage = false;

    documents = await fetchPage(colName, startIdPage, PAGE_SIZE, inclusive, sortOrder, transactionID);
  } else if (state.mode === 'sort') {
    checkFieldBox(sortArgs.fieldName);
    //get first document of cursor/page and sorting order
    if (same) {
      [startIdPage, startValuePage] = getFirstDocIdAndValue(sortArgs.fieldName);
      if (sortArgs.sortOrder) sortOrder = true;
      else sortOrder = false;
      inclusive = true;
    } else {
      if (next) [startIdPage, startValuePage] = getLastDocIdAndValue(sortArgs.fieldName);
      else [startIdPage, startValuePage] = getFirstDocIdAndValue(sortArgs.fieldName);
      if ((sortArgs.sortOrder && next) || (!sortArgs.sortOrder && !next)) sortOrder = true;
      else sortOrder = false;
      inclusive = false;
    }
    if (startIdPage === undefined) startIdPage = false;
    if (startValuePage === undefined) startValuePage = false;
    documents = await fetchSortedPage(
      colName,
      sortArgs.fieldName,
      startIdPage,
      startValuePage,
      PAGE_SIZE,
      inclusive,
      sortOrder,
      transactionID,
    );
  } else if (state.mode === 'filter') {
    checkFieldBox(filterArgs.fieldName);
    let startValue: Value = filterArgs.startValue;
    let endValue: Value = filterArgs.endValue;
    if (same) {
      [startIdPage, startValuePage] = getFirstDocIdAndValue(filterArgs.fieldName);
      sortOrder = true;
      inclusive = true;
    } else {
      if (next) {
        [startIdPage, startValuePage] = getLastDocIdAndValue(filterArgs.fieldName);
        sortOrder = true;
      } else {
        [startIdPage, startValuePage] = getFirstDocIdAndValue(filterArgs.fieldName);
        sortOrder = false;
        [startValue, endValue] = [endValue, startValue];
      }
      inclusive = false;
    }
    if (startIdPage && startValuePage) {
      documents = await fetchFilteredPage(
        colName,
        filterArgs.fieldName,
        startIdPage,
        startValuePage,
        PAGE_SIZE,
        inclusive,
        sortOrder,
        endValue,
        startValue,
        transactionID,
      );
    }
  } else if (state.mode === 'join') {
    let startId1: Value | undefined;
    let startId2: Value | undefined;
    let startValue: Value | undefined;
    if (same) {
      [startId1, startId2, startValue] = getDocsFromJoin(true, false);
      inclusive = true;
      sortOrder = true;
    } else {
      if (next) {
        [startId1, startId2, startValue] = getDocsFromJoin(false, true);
        inclusive = false;
        sortOrder = true;
      } else {
        [startId1, startId2, startValue] = getDocsFromJoin(false, false);
        inclusive = false;
        sortOrder = false;
      }
    }
    if (startId1 === undefined) startId1 = false;
    if (startId2 === undefined) startId2 = false;
    if (startValue === undefined) startValue = false;
    documents = await fetchJoinedPage(
      joinArgs.collectionName1,
      joinArgs.collectionName2,
      joinArgs.fieldName1,
      joinArgs.fieldName2,
      startId1,
      startValue,
      startId2,
      startValue,
      PAGE_SIZE,
      inclusive,
      sortOrder,
      transactionID,
    );
  }
  if (documents) {
    if (!next) {
      documents = documents.reverse();
    }
    return documents;
  }
}

export function populateNextPrevious() {
  const [prevDiv, pageNumberDiv, nextDiv] = clearPageDiv();
  const next = document.createElement('a');
  next.classList.add('next-previous');
  next.textContent = '>';
  const previous = document.createElement('a');
  previous.classList.add('next-previous');
  previous.textContent = '<';
  const pageSpan = document.createElement('span');
  pageSpan.classList.add('page-number');
  pageSpan.setAttribute('id', 'page-number');
  pageSpan.textContent = 'page';

  const transactionID = retrieveTransactionID();

  next.addEventListener('mousedown', () => {
    void (async () => {
      const documents = await switchPage(false, true, transactionID);
      if (documents) {
        const fields = getFieldNamesFromDocuments(documents);
        if (state.mode !== 'join') {
          populateFields(fields);
        }
        updateView(documents, transactionID);
      }
    })();
  });

  previous.addEventListener('mousedown', () => {
    void (async () => {
      const documents = await switchPage(false, false, transactionID);
      if (documents) {
        const fields = getFieldNamesFromDocuments(documents);
        if (state.mode !== 'join') {
          populateFields(fields);
        }
        updateView(documents, transactionID);
      }
    })();
  });

  prevDiv.appendChild(previous);
  pageNumberDiv.appendChild(pageSpan);
  nextDiv.appendChild(next);
}

export function clearPageDiv(): Array<HTMLDivElement> {
  const prevDiv = document.getElementById('prev-div') as HTMLDivElement;
  prevDiv.innerHTML = '';
  const nextDiv = document.getElementById('next-div') as HTMLDivElement;
  nextDiv.innerHTML = '';
  const pageNumberDiv = document.getElementById('page-number-div') as HTMLDivElement;
  pageNumberDiv.innerHTML = '';
  return [prevDiv, pageNumberDiv, nextDiv];
}
