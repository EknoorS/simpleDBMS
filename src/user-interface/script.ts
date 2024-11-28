import type { Collection, Field, Value } from "../simpledbms.mjs";


/**
 * TO DO: documentation
 * This function adds all collections to the sidebar of the website.
 *
 *
 */
async function populateCollections(): Promise<void> {
  const colHTMLEl = document.getElementById('collections') as HTMLElement;
  colHTMLEl.innerHTML = '';

  const collections = await fetchCollectionNames();
  collections.forEach((colName) => {
    const li: HTMLElement = document.createElement('li');
    li.setAttribute('class', 'collection-item');
    const button: HTMLButtonElement = document.createElement('button');
    button.setAttribute('id', 'collection-' + colName);
    button.setAttribute('data-collection', colName);
    button.setAttribute('class', 'collection-button');
    button.setAttribute('active','false');
    button.innerHTML = colName;
    button.addEventListener('click', () => {
      const documents = await fetchDocumentsFromCollection(colName)
      const fields = getFieldNamesFromDocuments(documents);
      handleCollectionClick(button, documents, fields);
    });
    li.appendChild(button);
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
  const documentHeader= document.getElementById('document-header') as HTMLElement;

  documentHeader.innerHTML = '';
  getVisibleFields().forEach((field) => {
    documentHeader.innerHTML += '<span class="field">' + field + '</span>';
  });
  documentHeader.innerHTML += '<span class="dummy-span"></span>';
}

/**
 * TODO: documentation
 *  */
function populateDocuments(
  documents: Array<Array<Field>>,
): void {
  const documentList = document.getElementById('document-list') as HTMLElement;
  documentList.innerHTML = '';
  documents.forEach((doc) => {
    populateDocument(documentList, doc);  
  });
}

function populateDocument(
  documentList: HTMLElement,
  doc: Array<Field>,
): void {
  const div = document.createElement('div');
  div.className = 'document';
  getVisibleFields().forEach((fieldName) => {
    let documentHasField = false;
    doc.forEach((field) => {
      if (field.name === fieldName) {
        div.innerHTML += '<span class="field-value" id="field-value-' + fieldName + '">' + field.value + '</span>';
        documentHasField = true
      } 
    })
    if (!documentHasField) {
      div.innerHTML += '<span class="field-value" id="field-value-' + fieldName + '"></span>';
    }
  });
  const buttonsDiv = document.createElement('div');

  const editDoc = document.createElement('button');
  editDoc.classList.add('small-button');
  editDoc.innerHTML = '<img src="images/modify.png" id="delete-icon">'
  editDoc.addEventListener('click', () => {
    openPopup()
    populateEditDocument(doc, div);
  })
  buttonsDiv.appendChild(editDoc)
  buttonsDiv.classList.add('document-button-container')

  const deleteDoc = document.createElement('button');
  deleteDoc.classList.add('small-button');
  deleteDoc.innerHTML = '<img src="images/delete.png" id="delete-icon">'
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
    //eknoor function to make collection
    console.log(colName);
    closePopup();
  })
  popupBody.appendChild(makeCollectionButton);
}

function populateEditDocument(
  doc: Array<Field>,
  docDiv: HTMLDivElement,
): void {
  populatePopupHeader('Edit Document');
  const popupBody = document.getElementById('popup-body') as HTMLDivElement;
  popupBody.innerHTML = '';

  doc.forEach((field) => {
    const editField = document.createElement('div');
    editField.classList.add("edit-field")
    const label = document.createElement('label');
    label.textContent = field.name + ':';
    label.setAttribute('for','field-edit-input-box-'+field.name)
    const fieldInput = document.createElement('input');
    fieldInput.type = 'text';
    fieldInput.placeholder = field.value.toString()
    fieldInput.classList.add('field-edit-input-box')
    fieldInput.setAttribute('id','field-edit-input-box-'+field.name)
    editField.appendChild(label)
    editField.appendChild(fieldInput)

    if (field.name !== 'id') {
      const deleteFieldButton = document.createElement('button');
      deleteFieldButton.classList.add('small-button');
      deleteFieldButton.innerHTML = '<img src="images/delete.png" id="delete-icon">';
      deleteFieldButton.addEventListener('click', () => {
        //eknoor function to remove field from document
        console.log(doc)
        console.log(field.name)
        popupBody.removeChild(editField);
      })
      editField.appendChild(deleteFieldButton)
    } 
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
function getVisibleFields(): string[] {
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
  documents: Array<Array<Field>>,
  fields: string[],
): void {
  const collectionsDiv = document.getElementById('collections') as HTMLUListElement;
  Array.from(collectionsDiv.getElementsByTagName('li')).forEach(listItem => {
    const button = listItem.getElementsByTagName('button')[0];
    button.setAttribute('active','false');
  })
  element.setAttribute('active','true');

  populateFields(fields);
  updateView(documents);
}


function getNewFieldValues(
  doc: Array<Field>
): Array<Field> {
  const output = new Array<Field>();
  doc.forEach((field) => {
    const inputElement = document.getElementById('field-edit-input-box-'+field.name) as HTMLInputElement;
    if (inputElement !== null) {
      const textInput = inputElement.value;
      if (textInput !== '') {
        if (textInput === 'true') {
          const newField: Field = {name: field.name, value: true}
          output.push(newField)}
        else if (textInput === 'false') {
          const newField: Field = {name: field.name, value: false}
          output.push(newField)
        } 
        else {
          const numericValue = Number(textInput)
          if (!isNaN(numericValue)) {
            const newField: Field = {name: field.name, value: numericValue}
            output.push(newField);
          }
          else {
            const newField: Field = {name: field.name, value: textInput}
            output.push(newField);
          }
        }
      }
    }
    else output.push(field);
  })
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

function getActiveCollection(): string {
  const colList = document.getElementById('collections') as HTMLUListElement;
  let output = "";
  Array.from(colList.getElementsByTagName('li')).forEach(listItem => {
    const button = listItem.getElementsByTagName('button')[0];
    const colName =  button.getAttribute('data-collection')
    if (button.getAttribute('active') === 'true' && colName) {
      output = colName;
    }
  })
  return output;
}

function updateDocumentFields(
  docDiv: HTMLDivElement,
  newDoc: Array<Field>
): void {
  Array.from(docDiv.getElementsByClassName('field-value')).forEach(span => {
    let key = span.getAttribute('id');
    if (key) {
      key = key.slice(12,key.length);
      let newValue: Value = '';
      newDoc.forEach(field => {
        if (field.name === key) newValue = field.value
      })
      span.textContent = newValue.toString()
    }
  })
}

/**
 * TODO: documentation
 *  */
function updateView(
  currentCollectionDocs: Array<Array<Field>>,
): void {
  populateHeader();
  populateDocuments(currentCollectionDocs);
}

function fetchCollectionNames(): Promise<string[]> {
  return fetch('/api/collection-names')
    .then((response) => response.json())
    .then((collections: Array<string>) => {
      return collections;
    })
}

function fetchDocumentsFromCollection(colName: string): Promise<Array<Array<Field>>> {
  return fetch(`/api/collection/${colName}`)
  .then((response) => response.json())
  .then((documents: Array<Array<Field>>) => {
    return documents;
  })
}

function getFieldNamesFromDocuments(documents: Field[][]): string[]







/**
 * TODO: add to main function? not sure if it will work since i dont know what html calls
 *  */
//This is a mock representation of two collections.
async function main() {
  const doc3 = new Map<string, Value>();
  doc3.set('id', 'Eiffel Tower');
  doc3.set('Type', 'Monument');
  doc3.set('Region', 'Europe');
  const doc4 = new Map<string, Value>();
  doc4.set('id', 'Grand Canyon');
  doc4.set('Type', 'Natural');
  doc4.set('Region', 'America');
  const places = {
    name: 'places',
    fields: ['id', 'Type', 'Region'],
    documents: [doc3, doc4],
  };
  const collectionsDocs = new Map<string, Array<Map<string, Value>>>();
  collectionsDocs.set('cities', cities.documents);
  collectionsDocs.set('places', places.documents);
  const collectionsNames = ['cities', 'places'];
  const collectionsFields = new Map<string, Array<string>>();
  collectionsFields.set('cities', cities.fields);
  collectionsFields.set('places', places.fields);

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
  const cities = [cityDoc1, cityDoc2]

  const placeDoc1: Array<Field> = [
    { name: 'id', value: 'Eiffel Tower' },
    { name: 'Type', value: 'Monument' },
    { name: 'Is_capital', value: true },
  ];
  const placeDoc2: Array<Field> = [
    { name: 'id', value: 'Grand Canyon' },
    { name: 'Type', value: 'Natural' },
    { name: 'Region', value: 'America' },
  ];
  
  const places = [placeDoc1, placeDoc2]
  

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('click', () => {
    const activeColName = getActiveCollection();
    console.log(activeColName);
    const activeCol = collectionsDocs.get(activeColName);
    if (typeof activeCol !== 'undefined') {
      updateView(activeCol);

    }
    //eknoor function to get documents of a collection
  });

  await populateCollections(
    collectionsNames,
    collectionsDocs,
    collectionsFields,
  );


  const colAddButton= document.getElementById('add-collection') as HTMLInputElement;
  colAddButton.addEventListener('click', () => {
    openPopup();
    populateAddCollection();
  });
}
main().catch(console.error);


