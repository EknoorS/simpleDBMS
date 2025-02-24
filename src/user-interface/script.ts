/* c8 ignore start browser */
// @author Arnaud Vauterin, Ward Van Nuffelen
// @date 2024-2-24

import { fetchCollectionNames, fetchDocumentsFromCollection, fetchCommit, fetchStartTransaction } from './fetchers.mjs';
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
} from './html-populators.mjs';
import { activateCollection, getFieldNamesFromDocuments } from './html-util.mjs';
import { getActiveCollectionName, signalChangeSaved, getSelectedCollectionName } from './html-util.mjs';

/**
 * Main function to be run by html
 *  */
async function main() {
  const navbar = document.getElementById('navbar') as HTMLDivElement;
  const commitButton = document.createElement('button');
  commitButton.classList.add('medium-button');
  commitButton.innerHTML = '<img src="images/floppy-disk.svg" id="floppy-disk-icon">';
  commitButton.addEventListener('mousedown', () => {
    void (async () => {
      await fetchCommit(retrieveTransactionID());
      storeTransactionID(undefined);
      signalChangeSaved();
    })();
  });
  navbar.appendChild(commitButton);

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('mousedown', () => {
    const activeColName = getActiveCollectionName();
    if (!document.getElementById('next-button')) {
      void (async () => {
        if (retrieveTransactionID() === undefined) await startTransaction();
        const documents = await fetchDocumentsFromCollection(activeColName, retrieveTransactionID());
        if (documents) {
          updateView(documents, retrieveTransactionID());
        }
      })();
    }
  });

  if (retrieveTransactionID() === undefined) await startTransaction();
  const collections = await fetchCollectionNames(retrieveTransactionID());
  if (collections) {
    await populateCollections(collections, retrieveTransactionID());
  }

  const colAddButton = document.getElementById('add-collection') as HTMLInputElement;
  colAddButton.addEventListener('mousedown', () => {
    void (async () => {
      openPopup();
      if (retrieveTransactionID() === undefined) await startTransaction();
      populateAddCollection(retrieveTransactionID());
    })();
  });

  const iterateButton = document.getElementById('iterate-start-button') as HTMLInputElement;
  iterateButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) await startTransaction();
      await handleIterateClick(retrieveTransactionID());
    })();
  });

  const sortButton = document.getElementById('sort-button') as HTMLInputElement;
  sortButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) await startTransaction();
      await handleSortClick(retrieveTransactionID());
    })();
  });

  const filterButton = document.getElementById('filter-button') as HTMLInputElement;
  filterButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) await startTransaction();
      await handleFilterClick(retrieveTransactionID());
    })();
  });

  const joinButton = document.getElementById('join-button') as HTMLInputElement;
  joinButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) await startTransaction();
      await handleJoinClick(retrieveTransactionID());
    })();
  });

  const groupButton = document.getElementById('group-button') as HTMLInputElement;
  groupButton.addEventListener('mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) await startTransaction();
      await handleGroupClick(retrieveTransactionID());
    })();
  });

  /*const collectionSelector1 = document.getElementById('join-collection-selector-1') as HTMLSelectElement;
  collectionSelector1.addEventListener('change', () => {
    void (async () => {
      await handleCollectionSelectorChange('join-collection-selector-1', 'field-selector-join-1');
    })();
  });

  const collectionSelector2 = document.getElementById('join-collection-selector-2') as HTMLSelectElement;
  collectionSelector2.addEventListener('change', () => {
    void (async () => {
      await handleCollectionSelectorChange('join-collection-selector-2', 'field-selector-join-2');
    })();
  });

  const collectionSelector3 = document.getElementById('group-collection-selector') as HTMLSelectElement;
  collectionSelector3.addEventListener('change', () => {
    void (async () => {
      await handleCollectionSelectorChange('group-collection-selector', 'field-selector-group-1');
      await handleCollectionSelectorChange('group-collection-selector', 'field-selector-group-2');
    })();
  });*/

  const loadCollectionButton = document.getElementById('load-collection') as HTMLButtonElement;
  loadCollectionButton.addEventListener('mousedown', () => {
    void (async () => {
      const colName = getSelectedCollectionName();
      activateCollection(colName);
      if (retrieveTransactionID() === undefined) await startTransaction();
      const documents = await fetchDocumentsFromCollection(colName, retrieveTransactionID());
      if (documents) {
        const fields = getFieldNamesFromDocuments(documents);
        handleCollectionClick(documents, fields);
      }
    })();
  });
}
main().catch(console.error);

/**
 * Start a transaction and save the ID
 */
async function startTransaction(): Promise<void> {
  return storeTransactionID(await fetchStartTransaction());
}

/**
 * Store the transaction ID in session storage
 * @param transactionID
 */
function storeTransactionID(transactionID?: number | void): void {
  const toStore = typeof transactionID === 'number' ? transactionID.toString() : 'undefined';
  sessionStorage.setItem('transactionID', toStore);
  return;
}

/**
 * Retrieve the transaction ID from session storage
 * @returns the transaction ID or 'undefined' if no transaction has started
 */
function retrieveTransactionID(): number | undefined {
  const storage = sessionStorage.getItem('transactionID');
  if (storage === null || storage === 'undefined') return undefined;
  else return parseInt(storage);
}
