/* c8 ignore start browser */
// @author Arnaud Vauterin, Ward Van Nuffelen [ChatGPT], Mats Vanhamel
// @date 2024-3-13

import { fetchCollectionAccess, fetchDocumentsFromCollection, fetchCommit } from './fetchers.mjs';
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
  handleCollectionClick,
  populateHeaderWithFields,
} from './html-populators.mjs';
import {
  activateCollection,
  eventListenerAccessControl,
  getFieldNamesFromDocuments,

  retrieveTransactionID,
  searchformFunction,
  showTransactionPopup,
  storeTransactionID,
  waitForTransactionID,
  getActiveCollectionName,
  signalChangeSaved,
  getSelectedCollectionName,
} from './html-util.mjs';


/**
 * Main function to initialize event listeners and fetch initial data.
 */
async function main() {
  storeTransactionID(undefined);
  const navbar = document.getElementById('navbar') as HTMLDivElement;
  const commitButton = document.getElementById('floppy-disk-icon') as HTMLInputElement;
  commitButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await fetchCommit(retrieveTransactionID());
      storeTransactionID(undefined);
      signalChangeSaved();

      updateView([[]], undefined);
      populateHeaderWithFields([]);
      const documentList = document.getElementById('document-list') as HTMLDivElement;
      documentList.innerHTML = '';
      const addDocumentDiv = document.getElementById('add-document-div') as HTMLDivElement;
      addDocumentDiv.innerHTML = '';
      //populateDocumentsWithAllFields(, [[]], []);
      await showTransactionPopup();
      await waitForTransactionID();
    })();
  });
  navbar.appendChild(commitButton);

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('mousedown', () => {
    const activeColName = getActiveCollectionName();
    if (!document.getElementById('next-button')) {
      void (async () => {
        if (retrieveTransactionID() === undefined) {
          await showTransactionPopup();
          await waitForTransactionID();
        }
        const ID = retrieveTransactionID();
        const documents = await fetchDocumentsFromCollection(activeColName, ID);
        if (documents) {
          updateView(documents, ID);
        }
      })();
    }
  });

  if (retrieveTransactionID() === undefined) {
    await showTransactionPopup();
    await waitForTransactionID();
  }
  const collections = await fetchCollectionAccess(retrieveTransactionID()!);
  if (collections) {
    populateCollections(collections, retrieveTransactionID());
  }

  const colAddButton = document.getElementById('add-collection') as HTMLInputElement;
  colAddButton.addEventListener('mousedown', () => {
    void (async () => {
      openPopup();
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      populateAddCollection(retrieveTransactionID());
    })();
  });

  const iterateButton = document.getElementById('iterate-start-button') as HTMLInputElement;
  iterateButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleIterateClick(retrieveTransactionID());
    })();
  });

  const sortButton = document.getElementById('sort-button') as HTMLInputElement;
  sortButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleSortClick(retrieveTransactionID());
    })();
  });

  const filterButton = document.getElementById('filter-button') as HTMLInputElement;
  filterButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleFilterClick(retrieveTransactionID());
    })();
  });

  const joinButton = document.getElementById('join-button') as HTMLInputElement;
  joinButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleJoinClick(retrieveTransactionID());
    })();
  });

  const groupButton = document.getElementById('group-button') as HTMLInputElement;
  groupButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleGroupClick(retrieveTransactionID());
    })();
  });

  const loginButton = document.getElementById('login-button') as HTMLInputElement;
  loginButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      eventListenerAccessControl('login', retrieveTransactionID());
    })();
  });
  const registerButton = document.getElementById('register-button') as HTMLInputElement;
  registerButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      eventListenerAccessControl('register', retrieveTransactionID());
    })();
  });
  const logoutButton = document.getElementById('logout-button') as HTMLInputElement;
  logoutButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      eventListenerAccessControl('logout', retrieveTransactionID());
    })();
  });

  const buttonSubmitActions: { [key: string]: (event: SubmitEvent) => Promise<void> | void } = {
    'search-form': (event) => searchformFunction(event, retrieveTransactionID()),
  };
  Object.entries(buttonSubmitActions).forEach(([id, action]) => {
    const button = document.getElementById(id);
    if (button) button.addEventListener('submit', (event) => void action(event));
  });

  const loadCollectionButton = document.getElementById('load-collection') as HTMLButtonElement;
  loadCollectionButton.addEventListener('mousedown', () => {
    void (async () => {
      const colName = getSelectedCollectionName();
      activateCollection(colName);
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      const documents = await fetchDocumentsFromCollection(colName, retrieveTransactionID());
      if (documents) {
        const fields = getFieldNamesFromDocuments(documents);
        handleCollectionClick(documents, fields, retrieveTransactionID());
      }
    },
  };

  const buttonSubmitActions: { [key: string]: (event: SubmitEvent) => Promise<void> | void } = {
    'search-form': (event) => searchformFunction(event),
  };

  // Attach event listeners dynamically
  Object.entries(buttonClickActions).forEach(([id, action]) => {
    const button = document.getElementById(id);
    if (button) button.addEventListener('click', () => void action());
  });

  Object.entries(buttonSubmitActions).forEach(([id, action]) => {
    const button = document.getElementById(id);
    if (button) button.addEventListener('submit', (event) => void action(event));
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
