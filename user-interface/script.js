
//This is a mock representation of two collections.
const collectionsData = {
  cities: {
      fields: ['id', 'Population', 'Country', 'Is Capital'],
      documents: [
          { id: 'New York', Population: 8419000, Country: 'USA', 'Is Capital': false },
          { id: 'Tokyo', Population: 13929000, Country: 'Japan', 'Is Capital': true },
      ],
  },
  places: {
      fields: ['id', 'Type', 'Region'],
      documents: [
          { id: 'Eiffel Tower', Type: 'Monument', Region: 'Europe' },
          { id: 'Grand Canyon', Type: 'Natural', Region: 'America' },
      ],
  },
};

/**
 * This function adds all collections to the sidebar of the website.
 * 
 * 
*/
function populateCollections() {
  collections.innerHTML = ''; // Clear existing content
  fetch('/api/collection-names')
  .then(response => response.json())
  .then(collections => {
    collections.forEach(collectionName => {
      const button = document.createElement('button');
      button.textContent = collectionName; // Display the collection name
      button.setAttribute('data-collection', collectionName); // Add data attribute
      button.setAttribute('id', `collection-${collectionName}`); // Add unique id
      button.className = 'collection-button';
      const listItem = document.createElement('li');
      listItem.className = 'collection-item';
      listItem.appendChild(button);
      collections.appendChild(listItem);
  });
  })
  
}

// Function to populate the fields
function populateFields(fields) {
  fieldsContainer.innerHTML = ''; // Clear existing fields
  fields.forEach(field => {
    if (field !== 'id') {
      const label = document.createElement('label');
      label.innerHTML = `<input type="checkbox" name="field" value="${field}"> ${field}`;
      label.querySelector('input').addEventListener('change', handleFieldChange);
      fieldsContainer.appendChild(label);
    }
  });
}

// Function to populate the document header
function populateHeader(fields) {
  documentHeader.innerHTML = ''; // Clear existing fields
  visibleFields.forEach(field => {
      const span = document.createElement('span');
      span.className = 'field';
      span.textContent = field;
      documentHeader.appendChild(span);
  });
}

// Function to populate the document list
function populateDocuments(documents) {
  documentList.innerHTML = ''; // Clear existing documents
  documents.forEach(doc => {
      const div = document.createElement('div');
      div.className = 'document';
      visibleFields.forEach(field => {
          const span = document.createElement('span');
          span.textContent = doc[field] || ''; // Show blank for missing fields
          div.appendChild(span);
      });
      documentList.appendChild(div);
  });
}

// Handle field checkbox changes
function handleFieldChange(event) {
  const field = event.target.value;
  if (event.target.checked) {
      // Add field to visible fields
      if (!visibleFields.includes(field)) {
          visibleFields.push(field);
      }
  } else {
      // Remove field from visible fields
      visibleFields = visibleFields.filter(f => f !== field);
  }
  updateView(); // Update the header and documents
}

// Handle collection clicks
function handleCollectionClick(event) {
  if (event.target.tagName === 'BUTTON') {
      selectedCollection = event.target.getAttribute('data-collection');
      const collection = collectionsData[selectedCollection];
      visibleFields = ['id']; // Reset visible fields to only 'id'
      populateFields(collection.fields);
      updateView();
  }
}

// Update header and documents
function updateView() {
  const currentCollection = collectionsData[selectedCollection];
  populateHeader(currentCollection.fields);
  populateDocuments(currentCollection.documents);
}

// Elements
const collections = document.getElementById('collections');
const fieldsContainer = document.getElementById('fields');
const documentHeader = document.getElementById('document-header');
const documentList = document.getElementById('document-list');

// State for visible fields
let visibleFields = ['id']; // Always include 'id'

// Populate collections and initialize default view
populateCollections(Object.keys(collectionsData));
let selectedCollection = Object.keys(collectionsData)[0]; // Default to first collection
collections.addEventListener('click', handleCollectionClick);

const defaultCollection = collectionsData[selectedCollection];
populateFields(defaultCollection.fields);
updateView();
