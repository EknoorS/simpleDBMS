/* c8 ignore start browser */
// @author Arnaud Vauterin, Ward Van Nuffelen [ChatGPT], Mats Vanhamel, Eknoor Singh
// @date 2024-3-13

import { fetchDocumentsFromCollection, fetchCommit } from './fetchers.mjs';
import {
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
  getFieldNamesFromDocuments,
  retrieveTransactionID,
  searchformFunction,
  showTransactionPopup,
  storeTransactionID,
  waitForTransactionID,
  getActiveCollectionName,
  signalChangeSaved,
  getSelectedCollectionName,
  assignTransactionID,
  handleTransactionButtonInitialisation,
  addFlag,
  removeFlag,
  showFlagPopup,
} from './html-util.mjs';

document.addEventListener('DOMContentLoaded', () => {
  console.log('DOM CONTENT LOADED');
  main().catch(console.error);
});

/**
 * Main function to initialize event listeners and fetch initial data.
 */
async function main() {
  storeTransactionID(undefined);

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

  await handleTransactionButtonInitialisation();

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

  addEventListenerIfExists('search-form', 'submit', ((event: SubmitEvent) => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        await showTransactionPopup();
        await waitForTransactionID();
      }
      await searchformFunction(event, retrieveTransactionID());
    })();
  }) as EventListener);

  addEventListenerIfExists('start-transaction-button', 'mousedown', () => {
    void (async () => {
      await showTransactionPopup();
      await waitForTransactionID();
    })();
  });
}

declare global {
  interface Window {
    assignTransactionID: typeof assignTransactionID;
  }
}

declare global {
  interface Window {
    showFlagPopup: typeof showFlagPopup;
    addFlag: typeof addFlag;
    removeFlag: typeof removeFlag;
  }
}

window.assignTransactionID = assignTransactionID;
window.showFlagPopup = showFlagPopup;
window.addFlag = addFlag;
window.removeFlag = removeFlag;
