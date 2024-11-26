/**
 * TO DO: documentation
 * This function adds all collections to the sidebar of the website.
 *
 *
 */
async function populateCollections(
  collections: string[],
  visibleFields: string[],
  colDocs: Map<string, Map<string, string | number | boolean>[]>,
  colFields: Map<string, string[]>,
): Promise<void> {
  const colHTMLEl = document.getElementById('collections') as HTMLElement;

  colHTMLEl.innerHTML = '';
  await fetch('/api/collection-names')
    .then((response) => response.json())
    .then((collections) => {
      console.log(collections);
    });
  collections.forEach((colName) => {
    const li: HTMLElement = document.createElement('li');
    li.setAttribute('class', 'collection-item');
    const button: HTMLButtonElement = document.createElement('button');
    button.setAttribute('id', 'collection-' + colName);
    button.setAttribute('data-collection', colName);
    button.setAttribute('class', 'collection-button');
    button.innerHTML = colName;
    button.addEventListener('click', () => {
      handleCollectionClick(button, visibleFields, colDocs, colFields);
    });
    li.appendChild(button);
    console.log(li);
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
function populateHeader(visibleFields: string[]) {
  const documentHeader= document.getElementById('document-header') as HTMLElement;

  documentHeader.innerHTML = '';
  visibleFields.forEach((field) => {
    documentHeader.innerHTML += '<span class="field">' + field + '</span>';
  });
  documentHeader.innerHTML += '<span class="dummy-span"></span>';
}

/**
 * TODO: documentation
 *  */
function populateDocuments(
  documents: Array<Map<string, string | number | boolean>>,
  visibleFields: string[],
): void {
  const documentList = document.getElementById('document-list') as HTMLElement;
  documentList.innerHTML = '';
  documents.forEach((doc) => {
    populateDocument(documentList, doc, visibleFields);  
  });
}

function populateDocument(
  documentList: HTMLElement,
  doc: Map<string,string|number|boolean>,
  visibleFields: string[]
): void {
  const div = document.createElement('div');
  div.className = 'document';
  visibleFields.forEach((field) => {
    if (typeof doc.get(field) === 'undefined') {
      div.innerHTML += '<span class="field-value" id="field-value-' + field + '"></span>';
    } 
    else {
      div.innerHTML += '<span class="field-value" id="field-value-' + field + '">' + doc.get(field) + '</span>';
    }
  });
  const buttonsDiv = document.createElement('div');

  const editDoc = document.createElement('button');
  editDoc.classList.add('small-button');
  const editImg = document.createElement('img');
  editImg.setAttribute('src','images/modify.png')
  editImg.setAttribute('id','edit-icon')
  editDoc.appendChild(editImg)
  editDoc.addEventListener('click', () => {
    openPopup()
    populateEditDocument(doc, div);
  })
  buttonsDiv.appendChild(editDoc)
  buttonsDiv.classList.add('document-button-container')

  const deleteDoc = document.createElement('button');
  deleteDoc.classList.add('small-button');
  const deleteImg = document.createElement('img');
  deleteImg.setAttribute('src','images/delete.png')
  deleteImg.setAttribute('id','delete-icon')
  deleteDoc.appendChild(deleteImg)
  deleteDoc.addEventListener('click', () => {
    //eknoor function to delete document
    documentList.removeChild(div);
    console.log(doc);
  })
  buttonsDiv.appendChild(deleteDoc)

  div.appendChild(buttonsDiv);
  documentList.appendChild(div);
}

function populateAddCollection(): void {
  populatePopupHeader('Add New Collection')
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';
  const collectionNameDiv = document.createElement('div');
  collectionNameDiv.classList.add('collection-name');
  const labelName = document.createElement('label');
  labelName.textContent = 'Name:'
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.placeholder = 'enter collection name' 
  nameInput.setAttribute('id','collection-name-input-box')
  collectionNameDiv.appendChild(labelName)
  collectionNameDiv.appendChild(nameInput)
  popupBody.appendChild(collectionNameDiv);

  const makeCollectionButton = document.createElement('button');
  makeCollectionButton.textContent = 'Make Collection'
  makeCollectionButton.addEventListener('click', () => {
    const colName = nameInput.value;
    // eknoor function to make collection
    console.log(colName);
    closePopup();
  })
  popupBody.appendChild(makeCollectionButton);
}

function populateEditDocument(
  doc: Map<string,string|number|boolean>,
  docDiv: HTMLDivElement,
): void {
  populatePopupHeader('Edit Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';

  doc.forEach((value: string|number|boolean, key: string) => {
    const editField = document.createElement('div');
    editField.classList.add("edit-field")
    const label = document.createElement('label');
    label.textContent = key + ':';
    label.setAttribute('for','field-edit-input-box-'+key)
    const fieldInput = document.createElement('input');
    fieldInput.type = 'text';
    fieldInput.placeholder = value.toString()
    fieldInput.classList.add('field-edit-input-box')
    fieldInput.setAttribute('id','field-edit-input-box-'+key)
    editField.appendChild(label)
    editField.appendChild(fieldInput)
    popupBody.appendChild(editField)
  })

  const applyChangesButton = document.createElement('button') as HTMLInputElement;
  applyChangesButton.textContent = 'Ok'
  applyChangesButton.addEventListener('click', () => {
    const newDoc = getNewFieldValues(doc);
    //eknoor function to change document
    console.log(newDoc);
    updateDocumentFields(docDiv,newDoc);
    closePopup();
  })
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
  closePopupButton.textContent = 'x'
  closePopupButton.classList.add('close-button')
  closePopupButton.addEventListener('click', closePopup);
  popupHeader.appendChild(closePopupButton);
}

/**
 * TO DO: documentation
 */
function handleFieldChange(): string[] {
  const fieldsContainer = document.getElementById('fields') as HTMLElement;
  const output: string[] = ['id']

  Array.from(fieldsContainer.getElementsByTagName('input')).forEach(field => {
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
function handleCollectionClick(
  element: HTMLButtonElement,
  visibleFields: string[],
  collectionsDocs: Map<string, Map<string, string | number | boolean>[]>,
  collectionsFields: Map<string, string[]>,
): void {
  visibleFields = ['id'];
  if (element.tagName === 'BUTTON') {
    const temp = element.getAttribute('data-collection');
    const col = temp ? temp : '';
    const temp1 = collectionsDocs.get(col);
    const docs = temp1 ? temp1 : new Array<Map<string, string | number | boolean>>();
    const temp2 = collectionsFields.get(col);
    const fields = temp2 ? temp2 : ['id'];
    populateFields(fields);
    updateView(docs, visibleFields);
  }
}

function getNewFieldValues(
  doc: Map<string,string|number|boolean>
): Map<string,string|number|boolean> {
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  const output = new Map<string,string|number|boolean>();
  Array.from(popupBody.getElementsByClassName('edit-field')).forEach(editField => {
    const temp = editField.getElementsByTagName('label')[0].textContent;
    let key = temp ? temp : "";
    key = key.slice(0,key.length-1)
    const textInput = editField.getElementsByTagName('input')[0].value;
    if (!textInput) {
      const oldValue = doc.get(key);
      if (typeof oldValue !== 'undefined') output.set(key, oldValue);
    }
    else if (textInput === 'true') output.set(key, true)
    else if (textInput === 'false') output.set(key, false)
    else {
      const numericValue = Number(textInput)
      if (!isNaN(numericValue)) {
        output.set(key, numericValue)
      }
      else output.set(key, textInput)
    }
  });
  return output;
}

function openPopup() {
  const overlay = document.getElementById("overlay") as HTMLDivElement;
  overlay.classList.remove('hidden')
  overlay.classList.add('visible')
}

function closePopup() {
  const overlay = document.getElementById("overlay") as HTMLDivElement;
  overlay.classList.remove('visible');
  overlay.classList.add('hidden')
}

function updateDocumentFields(
  docDiv: HTMLDivElement,
  newDoc: Map<string, string|number|boolean>
): void {
  Array.from(docDiv.getElementsByClassName('field-value')).forEach(span => {
    let key = span.getAttribute('id');
    if (key) {
      key = key.slice(12,key.length);
      const newValue = newDoc.get(key);
      if (typeof newValue !== 'undefined') span.textContent = newValue.toString()
    }
  })
}

/**
 * TODO: documentation
 *  */
function updateView(
  currentCollectionDocs: Array<Map<string, string | number | boolean>>,
  visibleFields: string[],
): void {
  populateHeader(visibleFields);
  populateDocuments(currentCollectionDocs, visibleFields);
}

/**
 * TODO: add to main function? not sure if it will work since i dont know what html calls
 *  */
//This is a mock representation of two collections.
async function main() {
  const doc1 = new Map<string, string | number | boolean>();
  doc1.set('id', 'New York');
  doc1.set('Population', 8419000);
  doc1.set('Country', 'USA');
  //doc1.set('Is Capital', false);
  const doc2 = new Map<string, string | number | boolean>();
  doc2.set('id', 'Tokyo');
  doc2.set('Population', 13929000);
  doc2.set('Country', 'Japan');
  doc2.set('Is Capital', true);
  const cities = {
    name: 'cities',
    fields: ['id', 'Population', 'Country', 'Is Capital'],
    documents: [doc1, doc2],
  };
  const doc3 = new Map<string, string | number | boolean>();
  doc3.set('id', 'Eiffel Tower');
  doc3.set('Type', 'Monument');
  doc3.set('Region', 'Europe');
  const doc4 = new Map<string, string | number | boolean>();
  doc4.set('id', 'Grand Canyon');
  doc4.set('Type', 'Natural');
  doc4.set('Region', 'America');
  const places = {
    name: 'places',
    fields: ['id', 'Type', 'Region'],
    documents: [doc3, doc4],
  };
  const collectionsDocs = new Map<string, Array<Map<string, string | number | boolean>>>();
  collectionsDocs.set('cities', cities.documents);
  collectionsDocs.set('places', places.documents);
  const collectionsNames = ['cities', 'places'];
  const collectionsFields = new Map<string, Array<string>>();
  collectionsFields.set('cities', cities.fields);
  collectionsFields.set('places', places.fields);

  let visibleFields = ['id'] as string[];

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('click', () => {
    visibleFields = handleFieldChange()
    updateView(defaultColDocs, visibleFields);
  });

  await populateCollections(
    collectionsNames,
    visibleFields,
    collectionsDocs,
    collectionsFields,
  );


  const colAddButton= document.getElementById('add-collection') as HTMLInputElement;
  colAddButton.addEventListener('click', () => {
    openPopup();
    populateAddCollection();
  });

  const defaultColName = 'cities';
  const temp1 = collectionsFields.get(defaultColName);
  const defaultColFields = temp1 ? temp1 : ['id'];
  const temp2 = collectionsDocs.get(defaultColName);
  const defaultColDocs = temp2 ? temp2 : new Array<Map<string, string | number | boolean>>();
  populateFields(defaultColFields);
  updateView(defaultColDocs, visibleFields);
}
main().catch(console.error);
