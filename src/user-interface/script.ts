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
  AlertUser,
} from './html-populators.mjs';
import {
  activateCollection,
  getFieldNamesFromDocuments,
  retrieveTransactionID,
  searchformFunction,
  showTransactionPopup,
  storeTransactionID,
  waitForTransactionID,
  getActiveCollectionName,
  signalChangeSaved,
  getSelectedCollectionName,
  startTransaction,
} from './html-util.mjs';

document.addEventListener('DOMContentLoaded', () => {
  main().catch(console.error);
  console.log('DOM CONTENT LOADED');
});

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

  /**
   * Utility function to safely add an event listener to an element if it exists.
   * @param elementId - The ID of the element.
   * @param eventType - The type of event to listen for (e.g., 'mousedown').
   * @param listener - The event listener function.
   */
  function addEventListenerIfExists(
    elementId: string,
    eventType: string,
    listener: EventListenerOrEventListenerObject,
  ): void {
    const element = document.getElementById(elementId);
    if (element) {
      element.addEventListener(eventType, listener);
    }
  }

  // Example usage of the utility function for all buttons
  addEventListenerIfExists('add-collection', 'mousedown', () => {
    void (async () => {
      openPopup();
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      populateAddCollection(retrieveTransactionID());
    })();
  });

  addEventListenerIfExists('iterate-start-button', 'mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleIterateClick(retrieveTransactionID());
    })();
  });

  addEventListenerIfExists('sort-button', 'mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleSortClick(retrieveTransactionID());
    })();
  });

  addEventListenerIfExists('filter-button', 'mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleFilterClick(retrieveTransactionID());
    })();
  });

  addEventListenerIfExists('join-button', 'mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleJoinClick(retrieveTransactionID());
    })();
  });

  addEventListenerIfExists('group-button', 'mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await handleGroupClick(retrieveTransactionID());
    })();
  });

  addEventListenerIfExists('load-collection', 'mousedown', () => {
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
    })();
  });

  addEventListenerIfExists('searchbarButton', 'submit', ((event: SubmitEvent) => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await searchformFunction(event, retrieveTransactionID());
    })();
  }) as EventListener);
}

async function assignTransactionID(event: Event) {
  const transactionIDInput = document.getElementById('transactionID') as HTMLInputElement;
  event.preventDefault();
  if (retrieveTransactionID() === undefined) {
    await startTransaction(new Set<string>());
  }

  if (transactionIDInput) {
    transactionIDInput.value = String(retrieveTransactionID()); // Set hidden input value

    console.log(retrieveTransactionID());
    // Explicitly cast event.target to an HTMLFormElement before calling submit()
    const form = event.target as HTMLFormElement;
    form.submit();
  } else {
    AlertUser('TransactionID Failure', 'Assigning Transaction id failed in the span (hbs view) Contact Eknoor');
  }
}

declare global {
  interface Window {
    assignTransactionID: typeof assignTransactionID;
  }
}

window.assignTransactionID = assignTransactionID;
