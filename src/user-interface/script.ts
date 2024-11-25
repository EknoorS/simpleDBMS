
//This is a mock representation of two collections.
const doc1 = new Map<string, string|number|boolean>();
doc1.set('id', 'New York');
doc1.set('Population', 8419000);
doc1.set('Country', 'USA');
doc1.set('Is Capital', false);
const doc2 = new Map<string, string|number|boolean>();
doc2.set('id', 'Tokyo');
doc2.set('Population', 13929000);
doc2.set('Country', 'Japan');
doc2.set('Is Capital', true);
const cities = {
      name: 'cities',
      fields: ['id', 'Population', 'Country', 'Is Capital'],
      documents: [doc1, doc2],
}
const doc3 = new Map<string, string|number|boolean>();
doc3.set('id', 'Eiffel Tower');
doc3.set('Type', 'Monument');
doc3.set('Region', 'Europe');
const doc4 = new Map<string, string|number|boolean>();
doc4.set('id', 'Grand Canyon');
doc4.set('Type', 'Natural');
doc4.set('Region', 'America');
const places = {
      name: 'places',
      fields: ['id', 'Type', 'Region'],
      documents: [doc3,doc4]
}
const collectionsDocs = new Map<string,Array<Map<string,string|number|boolean>>>(); 
collectionsDocs.set('cities', cities.documents);
collectionsDocs.set('places', places.documents);
const collectionsNames = ['cities', 'places'];
const collectionsFields = new Map<string,Array<string>>();
collectionsFields.set('cities', cities.fields);
collectionsFields.set('places', places.fields);


/**
 * TO DO: documentation
 * This function adds all collections to the sidebar of the website.
 * 
 * 
*/
function populateCollections(colHTMLEl: HTMLElement,
  collections: string[],
  fieldsContainer: HTMLElement,
  visibleFields: string[],
  documentHeader: HTMLElement,
  documentList: HTMLElement,
  colDocs: Map<string,Map<string,string|number|boolean>[]>,
  colFields: Map<string, string[]>): void {
  colHTMLEl.innerHTML = '';
  /*fetch('/api/collection-names')
  .then(response => response.json())
  .then(collections => {
    collections.forEach(collectionName => {
      const button = document.createElement('button');
      button.textContent = collectionName; 
      button.setAttribute('data-collection', collectionName); 
      button.setAttribute('id', `collection-${collectionName}`);
      button.className = 'collection-button';
      const listItem = document.createElement('li');
      listItem.className = 'collection-item';
      listItem.appendChild(button);
      collections.appendChild(listItem);
  });
  })*/
  collections.forEach(colName => {
    const li: HTMLLIElement = document.createElement('li');
    li.setAttribute('class', 'collection-item');
    const button: HTMLButtonElement = document.createElement('button');
    button.setAttribute('id', 'collection-'+colName)
    button.setAttribute('data-collection', colName)
    button.setAttribute('class', 'collection-button')
    button.innerHTML = colName;
    button.addEventListener('click', () => {
      handleCollectionClick(button, fieldsContainer, visibleFields,
         documentHeader, documentList, colDocs, colFields);
    li.appendChild(button);
    console.log(li);
    colHTMLEl.appendChild(li);
    });
  });
}

/**
 * TODO: documentation
 *  */
function populateFields(
  fieldsContainer: HTMLElement,
  fields: Array<string>,
  visibleFields: string[],
  documentHeader: HTMLElement,
  documentList: HTMLElement,
  currentCollectionDocs: Array<Map<string,string|number|boolean>>): void {
  fieldsContainer.innerHTML = ''; 
  fields.forEach(field => {
    if (field !== 'id') {
      const label: HTMLLabelElement = document.createElement('label');
      const checkbox: HTMLInputElement = document.createElement('input');
      checkbox.setAttribute('type','checkbox');
      checkbox.setAttribute('name','field');
      checkbox.setAttribute('value',field);
      checkbox.addEventListener('change', () => 
        handleFieldChange(checkbox, visibleFields, documentHeader, documentList, currentCollectionDocs));
      label.innerHTML = label.innerHTML + field;
      label.appendChild(checkbox);
      fieldsContainer.appendChild(label);
    }
  });
}

/**
 * TODO: documentation
 *  */
function populateHeader(documentHeader: HTMLElement, visibleFields: string[]) {
  documentHeader.innerHTML = ''; 
  visibleFields.forEach(field => {
    documentHeader.innerHTML += '<span class="field">' + field + '</span>'; 
  });
}

/**
 * TODO: documentation
 *  */
function populateDocuments(
  documentList: HTMLElement, 
  documents: Array<Map<string, string| number | boolean>>, 
  visibleFields: string[]): void {
  
  documentList.innerHTML = ''; 
  documents.forEach(doc => {
      const div = document.createElement('div');
      div.className = 'document';
      visibleFields.forEach(field => {
          div.innerHTML += '<span>' + doc.get(field) + '</span>';
      });
      documentList.appendChild(div);
  });
}

/**
 * TODO: documentation
 *  */
function handleFieldChange(
  element : HTMLInputElement,
  visibleFields: string[],
  documentHeader: HTMLElement,
  documentList: HTMLElement,
  currentCollectionDocs: Array<Map<string,string|number|boolean>>,): void {
  const field = element.getAttribute('value');
  if (element.checked && field) {
    if (!visibleFields.includes(field)) {
        visibleFields.push(field);
    }
  } else {
      visibleFields = visibleFields.filter(f => f !== field);
  }
  updateView(documentHeader, documentList, currentCollectionDocs, visibleFields); 
}

/**
 * TODO: documentation
 *  */
function handleCollectionClick(
  element : HTMLButtonElement,
  fieldsContainer: HTMLElement,
  visibleFields: string[],
  documentHeader: HTMLElement,
  documentList: HTMLElement,
  collectionsDocs: Map<string,Map<string,string|number|boolean>[]>,
  collectionsFields: Map<string, string[]>): void {
  visibleFields = ['id'];
  if (element.tagName === 'BUTTON') {
      const temp = element.getAttribute('data-collection');
      const col = temp ? temp : "";
      const temp1 = collectionsDocs.get(col)
      const docs = temp1 ? temp1 : new Array<Map<string,string|number|boolean>>();
      const temp2 = collectionsFields.get(col);
      const fields = temp2 ? temp2 : ['id'];
      populateFields(fieldsContainer, fields, visibleFields, documentHeader, documentList, docs);
      updateView(documentHeader, documentList, docs, visibleFields);

  }
}

/**
 * TODO: documentation
 *  */
function updateView(
  documentHeader: HTMLElement, 
  documentList: HTMLElement,
  currentCollectionDocs: Array<Map<string,string|number|boolean>>,
  visibleFields: string[]): void {
  
  populateHeader(documentHeader, visibleFields);
  populateDocuments(documentList, currentCollectionDocs, visibleFields);
}

/**
 * TODO: add to main function? not sure if it will work since i dont know what html calls
 *  */
const collectionsOrNull: HTMLElement | null = document.getElementById('collections');
const fieldsContainerOrNull: HTMLElement | null = document.getElementById('fields');
const documentHeaderOrNull: HTMLElement | null = document.getElementById('document-header');
const documentListOrNull: HTMLElement | null = document.getElementById('document-list');

if (collectionsOrNull && fieldsContainerOrNull && documentHeaderOrNull && documentListOrNull) {
  const collections: HTMLElement = collectionsOrNull;
  const fieldsContainer: HTMLElement = fieldsContainerOrNull;
  const documentHeader: HTMLElement = documentHeaderOrNull;
  const documentList: HTMLElement = documentListOrNull;
  
  const visibleFields = ['id'] as string[]; 

  populateCollections(collectionsNames, fieldsContainer, visibleFields,
  documentHeader, documentList, collectionsDocs, collectionsFields);
    
  const defaultColName = 'cities'
  const temp1 = collectionsFields.get(defaultColName);
  const defaultColFields = temp1 ? temp1 : ['id'];
  const temp2 = collectionsDocs.get(defaultColName);
  const defaultColDocs = temp2 ? temp2 : new Array<Map<string,string|number|boolean>>();
  populateFields(fieldsContainer, defaultColFields, visibleFields,
  documentHeader, documentList, defaultColDocs);
  updateView(documentHeader, documentList, defaultColDocs, visibleFields);

}
else throw new Error("HTMLElement not found");

