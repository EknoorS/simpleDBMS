/* c8 ignore start browser */
// @author Arnaud Vauterin, Ward Van Nuffelen [ChatGPT], Mats Vanhamel
// @date 2024-3-13

import type { Value } from '../simpledbms.mjs';
import { fetchCollectionAccess, fetchCommit, fetchPage } from './fetchers.mjs';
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
  switchPage,
  populatePopupHeader,
} from './html-populators.mjs';
import {
  activateCollection,
  eventListenerAccessControl,
  getFieldNamesFromDocuments,
  spamDocuments,
  retrieveTransactionID,
  searchformFunction,
  showTransactionPopup,
  storeTransactionID,
  waitForTransactionID,
  signalChangeSaved,
  getSelectedCollectionName,
} from './html-util.mjs';
export const PAGE_SIZE = 10;

//global variables
export const state: { mode: 'default' | 'sort' | 'filter' | 'join' } = { mode: 'default' };
export const sortArgs: { sortOrder: boolean; fieldName: string } = { sortOrder: true, fieldName: '' };
export const filterArgs: { sortOrder: boolean; fieldName: string; startValue: Value; endValue: Value } = {
  sortOrder: true,
  fieldName: '',
  startValue: '',
  endValue: '',
};
export const joinArgs: { collectionName1: string; collectionName2: string; fieldName1: string; fieldName2: string } = {
  collectionName1: '',
  collectionName2: '',
  fieldName1: '',
  fieldName2: '',
};

/**
 * Main function to be run by html
 *  */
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
    if (!document.getElementById('next-button')) {
      void (async () => {
        if (retrieveTransactionID() === undefined) {
          await showTransactionPopup();
          await waitForTransactionID();
        }
        const ID = retrieveTransactionID();
        const documents = await switchPage(true, true, ID);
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
    eventListenerAccessControl('login');
  });
  const registerButton = document.getElementById('register-button') as HTMLInputElement;
  registerButton.addEventListener('mousedown', () => {
    eventListenerAccessControl('register');
  });
  const logoutButton = document.getElementById('logout-button') as HTMLInputElement;
  logoutButton.addEventListener('mousedown', () => {
    eventListenerAccessControl('logout');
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
      state.mode = 'default';
      const colName = getSelectedCollectionName();
      if (colName === '') return;
      activateCollection(colName);
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      const documents = await fetchPage(colName, false, PAGE_SIZE, true, true, retrieveTransactionID());
      if (documents) {
        const fields = getFieldNamesFromDocuments(documents);
        handleCollectionClick(documents, fields, retrieveTransactionID());
      }
    })();
  });

  const debugButton = document.getElementById('debug') as HTMLButtonElement;
  debugButton.addEventListener('mousedown', () => {
    populatePopupHeader('Debug');
    const popupBody = document.getElementById('popup-body') as HTMLDivElement;
    popupBody.innerHTML = '';
    const spamDocumentsButton = document.createElement('button');
    spamDocumentsButton.textContent = 'Spam Documents (empty collection)';
    spamDocumentsButton.addEventListener('mousedown', () => {
      void (async () => {
        await spamDocuments();
      })();
    });
    popupBody.appendChild(spamDocumentsButton);
    openPopup();
  });
}

main().catch(console.error);
