//This is a mock representation of two collections.
var doc1 = new Map();
doc1.set('id', 'New York');
doc1.set('Population', 8419000);
doc1.set('Country', 'USA');
doc1.set('Is Capital', false);
var doc2 = new Map();
doc2.set('id', 'Tokyo');
doc2.set('Population', 13929000);
doc2.set('Country', 'Japan');
doc2.set('Is Capital', true);
var cities = {
    name: 'cities',
    fields: ['id', 'Population', 'Country', 'Is Capital'],
    documents: [doc1, doc2],
};
var doc3 = new Map();
doc3.set('id', 'Eiffel Tower');
doc3.set('Type', 'Monument');
doc3.set('Region', 'Europe');
var doc4 = new Map();
doc4.set('id', 'Grand Canyon');
doc4.set('Type', 'Natural');
doc4.set('Region', 'America');
var places = {
    name: 'places',
    fields: ['id', 'Type', 'Region'],
    documents: [doc3, doc4]
};
var collectionsDocs = new Map();
collectionsDocs.set('cities', cities.documents);
collectionsDocs.set('places', places.documents);
var collectionsNames = ['cities', 'places'];
var collectionsFields = new Map();
collectionsFields.set('cities', cities.fields);
collectionsFields.set('places', places.fields);
/**
 * TO DO: documentation
 * This function adds all collections to the sidebar of the website.
 *
 *
*/
function populateCollections(colHTMLEl, collections, fieldsContainer, visibleFields, documentHeader, documentList, colDocs, colFields) {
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
    collections.forEach(function (colName) {
        var li = document.createElement('li');
        li.setAttribute('class', 'collection-item');
        var button = document.createElement('button');
        button.setAttribute('id', 'collection-' + colName);
        button.setAttribute('data-collection', colName);
        button.setAttribute('class', 'collection-button');
        button.innerHTML = colName;
        button.addEventListener('click', function () {
            handleCollectionClick(button, fieldsContainer, visibleFields, documentHeader, documentList, colDocs, colFields);
            li.appendChild(button);
            console.log(li);
            colHTMLEl.appendChild(li);
        });
    });
}
/**
 * TODO: documentation
 *  */
function populateFields(fieldsContainer, fields, visibleFields, documentHeader, documentList, currentCollectionDocs) {
    fieldsContainer.innerHTML = '';
    fields.forEach(function (field) {
        if (field !== 'id') {
            var label = document.createElement('label');
            var checkbox_1 = document.createElement('input');
            checkbox_1.setAttribute('type', 'checkbox');
            checkbox_1.setAttribute('name', 'field');
            checkbox_1.setAttribute('value', field);
            checkbox_1.addEventListener('change', function () {
                return handleFieldChange(checkbox_1, visibleFields, documentHeader, documentList, currentCollectionDocs);
            });
            label.innerHTML = label.innerHTML + field;
            label.appendChild(checkbox_1);
            fieldsContainer.appendChild(label);
        }
    });
}
/**
 * TODO: documentation
 *  */
function populateHeader(documentHeader, visibleFields) {
    documentHeader.innerHTML = '';
    visibleFields.forEach(function (field) {
        documentHeader.innerHTML += '<span class="field">' + field + '</span>';
    });
}
/**
 * TODO: documentation
 *  */
function populateDocuments(documentList, documents, visibleFields) {
    documentList.innerHTML = '';
    documents.forEach(function (doc) {
        var div = document.createElement('div');
        div.className = 'document';
        visibleFields.forEach(function (field) {
            div.innerHTML += '<span>' + doc.get(field) + '</span>';
        });
        documentList.appendChild(div);
    });
}
/**
 * TODO: documentation
 *  */
function handleFieldChange(element, visibleFields, documentHeader, documentList, currentCollectionDocs) {
    var field = element.getAttribute('value');
    if (element.checked && field) {
        if (!visibleFields.includes(field)) {
            visibleFields.push(field);
        }
    }
    else {
        visibleFields = visibleFields.filter(function (f) { return f !== field; });
    }
    updateView(documentHeader, documentList, currentCollectionDocs, visibleFields);
}
/**
 * TODO: documentation
 *  */
function handleCollectionClick(element, fieldsContainer, visibleFields, documentHeader, documentList, collectionsDocs, collectionsFields) {
    visibleFields = ['id'];
    if (element.tagName === 'BUTTON') {
        var temp = element.getAttribute('data-collection');
        var col = temp ? temp : "";
        var temp1 = collectionsDocs.get(col);
        var docs = temp1 ? temp1 : new Array();
        var temp2 = collectionsFields.get(col);
        var fields = temp2 ? temp2 : ['id'];
        populateFields(fieldsContainer, fields, visibleFields, documentHeader, documentList, docs);
        updateView(documentHeader, documentList, docs, visibleFields);
    }
}
/**
 * TODO: documentation
 *  */
function updateView(documentHeader, documentList, currentCollectionDocs, visibleFields) {
    populateHeader(documentHeader, visibleFields);
    populateDocuments(documentList, currentCollectionDocs, visibleFields);
}
/**
 * TODO: add to main function? not sure if it will work since i dont know what html calls
 *  */
var collectionsOrNull = document.getElementById('collections');
var fieldsContainerOrNull = document.getElementById('fields');
var documentHeaderOrNull = document.getElementById('document-header');
var documentListOrNull = document.getElementById('document-list');
if (collectionsOrNull && fieldsContainerOrNull && documentHeaderOrNull && documentListOrNull) {
    var collections = collectionsOrNull;
    var fieldsContainer = fieldsContainerOrNull;
    var documentHeader = documentHeaderOrNull;
    var documentList = documentListOrNull;
    var visibleFields = ['id'];
    populateCollections(collections, collectionsNames, fieldsContainer, visibleFields, documentHeader, documentList, collectionsDocs, collectionsFields);
    var defaultColName = 'cities';
    var temp1 = collectionsFields.get(defaultColName);
    var defaultColFields = temp1 ? temp1 : ['id'];
    var temp2 = collectionsDocs.get(defaultColName);
    var defaultColDocs = temp2 ? temp2 : new Array();
    populateFields(fieldsContainer, defaultColFields, visibleFields, documentHeader, documentList, defaultColDocs);
    updateView(documentHeader, documentList, defaultColDocs, visibleFields);
}
else
    throw new Error("HTMLElement not found");
