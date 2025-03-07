/* c8 ignore start browser */
// @author Arnaud Vauterin, Eknoor Singh, Mats Vanhamel
// @date 2024-02-18

import { fetchCollectionNames, fetchDocumentsFromCollection, fetchCommit } from './fetchers.mjs';
import {
  populateCollections,
  populateAddCollection,
  openPopup,
  updateView,
  handleIterateClick,
  handleSortClick,
  handleFilterClick,
  handleJoinClick,
  handleGroupClick,
  handleCollectionClick
} from './html-populators.mjs';
import {
  activateCollection,
  eventListenerAccessControl,
  getFieldNamesFromDocuments,
  updateAuthInformation
} from './html-util.mjs';
import { getActiveCollectionName, signalChangeSaved, getSelectedCollectionName } from './html-util.mjs';

document.addEventListener('DOMContentLoaded', () => {
  console.log('DOM fully loaded and parsed');
  main().catch(console.error);
});

/**
 * Main function to initialize event listeners and fetch initial data.
 */
async function main() {
  setupEventListeners();
  await initializeCollections();
}

/**
 * Sets up all event listeners on buttons and UI elements.
 */
function setupEventListeners() {
  // Action buttons
  const buttonActions: { [key: string]: () => Promise<void> | void } = {
    'floppy-disk-icon': async () => {
      await fetchCommit();
      signalChangeSaved();
    },
    'login-button': () => eventListenerAccessControl('login'),
    'register-button': () => eventListenerAccessControl('register'),
    'logout-button': () => eventListenerAccessControl('logout'),
    'privilege-button': () => updateAuthInformation(),
    'add-collection': () => {
      openPopup();
      populateAddCollection();
    },
    'iterate-start-button': () => handleIterateClick(),
    'sort-button': () => handleSortClick(),
    'filter-button': () => handleFilterClick(),
    'join-button': () => handleJoinClick(),
    'group-button': () => handleGroupClick(),
    'lock-in': async () => {
      if (!document.getElementById('next-button')) {
        const activeColName = getActiveCollectionName();
        const documents = await fetchDocumentsFromCollection(activeColName);
        if (documents) updateView(documents);
      }
    },
    'load-collection': async () => {
      const colName = getSelectedCollectionName();
      activateCollection(colName);
      const documents = await fetchDocumentsFromCollection(colName);
      if (documents) {
        const fields = getFieldNamesFromDocuments(documents);
        handleCollectionClick(documents, fields);
      }
    }
  };

  // Attach event listeners dynamically
  Object.entries(buttonActions).forEach(([id, action]) => {
    const button = document.getElementById(id);
    if (button) button.addEventListener('click', () => void action());
  });
}

/**
 * Fetches and populates collections in the UI.
 */
async function initializeCollections() {
  
  const collections = await fetchCollectionNames();
  if (collections) {
    await populateCollections(collections);
  }
}
