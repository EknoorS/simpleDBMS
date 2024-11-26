var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
/**
 * TO DO: documentation
 * This function adds all collections to the sidebar of the website.
 *
 *
 */
function populateCollections(colHTMLEl, collections, fieldsContainer, visibleFields, documentHeader, documentList, colDocs, colFields) {
    return __awaiter(this, void 0, void 0, function () {
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    colHTMLEl.innerHTML = '';
                    return [4 /*yield*/, fetch('/api/collection-names')
                            .then(function (response) { return response.json(); })
                            .then(function (collections) {
                            console.log(collections);
                        })];
                case 1:
                    _a.sent();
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
                        });
                        li.appendChild(button);
                        console.log(li);
                        colHTMLEl.appendChild(li);
                    });
                    return [2 /*return*/];
            }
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
        var col = temp ? temp : '';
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
//This is a mock representation of two collections.
function main() {
    return __awaiter(this, void 0, void 0, function () {
        var doc1, doc2, cities, doc3, doc4, places, collectionsDocs, collectionsNames, collectionsFields, collectionsOrNull, fieldsContainerOrNull, documentHeaderOrNull, documentListOrNull, collections, fieldsContainer, documentHeader, documentList, visibleFields, defaultColName, temp1, defaultColFields, temp2, defaultColDocs;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    doc1 = new Map();
                    doc1.set('id', 'New York');
                    doc1.set('Population', 8419000);
                    doc1.set('Country', 'USA');
                    doc1.set('Is Capital', false);
                    doc2 = new Map();
                    doc2.set('id', 'Tokyo');
                    doc2.set('Population', 13929000);
                    doc2.set('Country', 'Japan');
                    doc2.set('Is Capital', true);
                    cities = {
                        name: 'cities',
                        fields: ['id', 'Population', 'Country', 'Is Capital'],
                        documents: [doc1, doc2],
                    };
                    doc3 = new Map();
                    doc3.set('id', 'Eiffel Tower');
                    doc3.set('Type', 'Monument');
                    doc3.set('Region', 'Europe');
                    doc4 = new Map();
                    doc4.set('id', 'Grand Canyon');
                    doc4.set('Type', 'Natural');
                    doc4.set('Region', 'America');
                    places = {
                        name: 'places',
                        fields: ['id', 'Type', 'Region'],
                        documents: [doc3, doc4],
                    };
                    collectionsDocs = new Map();
                    collectionsDocs.set('cities', cities.documents);
                    collectionsDocs.set('places', places.documents);
                    collectionsNames = ['cities', 'places'];
                    collectionsFields = new Map();
                    collectionsFields.set('cities', cities.fields);
                    collectionsFields.set('places', places.fields);
                    collectionsOrNull = document.getElementById('collections');
                    fieldsContainerOrNull = document.getElementById('fields');
                    documentHeaderOrNull = document.getElementById('document-header');
                    documentListOrNull = document.getElementById('document-list');
                    if (!(collectionsOrNull && fieldsContainerOrNull && documentHeaderOrNull && documentListOrNull)) return [3 /*break*/, 2];
                    collections = collectionsOrNull;
                    fieldsContainer = fieldsContainerOrNull;
                    documentHeader = documentHeaderOrNull;
                    documentList = documentListOrNull;
                    visibleFields = ['id'];
                    return [4 /*yield*/, populateCollections(collections, collectionsNames, fieldsContainer, visibleFields, documentHeader, documentList, collectionsDocs, collectionsFields)];
                case 1:
                    _a.sent();
                    defaultColName = 'cities';
                    temp1 = collectionsFields.get(defaultColName);
                    defaultColFields = temp1 ? temp1 : ['id'];
                    temp2 = collectionsDocs.get(defaultColName);
                    defaultColDocs = temp2 ? temp2 : new Array();
                    populateFields(fieldsContainer, defaultColFields, visibleFields, documentHeader, documentList, defaultColDocs);
                    updateView(documentHeader, documentList, defaultColDocs, visibleFields);
                    return [3 /*break*/, 3];
                case 2: throw new Error('HTMLElement not found');
                case 3: return [2 /*return*/];
            }
        });
    });
}
main().catch(console.error);
