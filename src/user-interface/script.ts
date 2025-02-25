/* c8 ignore start browser */
// @author Arnaud Vauterin
// @date 2024-12-2

import { fetchCollectionNames, fetchCommit, fetchPage } from './fetchers.mjs';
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
import { activateCollection, getFieldNamesFromDocuments, getFirstDocId } from './html-util.mjs';
import { getActiveCollectionName, signalChangeSaved, getSelectedCollectionName } from './html-util.mjs';

export const PAGE_SIZE = 10;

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
      await fetchCommit();
      signalChangeSaved();
    })();
  });
  navbar.appendChild(commitButton);

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('mousedown', () => {
    const activeColName = getActiveCollectionName();
    if (!document.getElementById('next-button')) {
      void (async () => {
        let startId = getFirstDocId();
        if (startId === undefined) {
          startId = false;
        }
        const documents = await fetchPage(activeColName, startId, PAGE_SIZE, true, true);
        if (documents) {
          updateView(documents);
        }
      })();
    }
  });

  const collections = await fetchCollectionNames();
  if (collections) {
    populateCollections(collections);
  }

  const colAddButton = document.getElementById('add-collection') as HTMLInputElement;
  colAddButton.addEventListener('mousedown', () => {
    openPopup();
    populateAddCollection();
  });

  const iterateButton = document.getElementById('iterate-start-button') as HTMLInputElement;
  iterateButton.addEventListener('mousedown', () => {
    void (async () => {
      await handleIterateClick();
    })();
  });

  const sortButton = document.getElementById('sort-button') as HTMLInputElement;
  sortButton.addEventListener('mousedown', () => {
    void (async () => {
      await handleSortClick();
    })();
  });

  const filterButton = document.getElementById('filter-button') as HTMLInputElement;
  filterButton.addEventListener('mousedown', () => {
    void (async () => {
      await handleFilterClick();
    })();
  });

  const joinButton = document.getElementById('join-button') as HTMLInputElement;
  joinButton.addEventListener('mousedown', () => {
    void (async () => {
      await handleJoinClick();
    })();
  });

  const groupButton = document.getElementById('group-button') as HTMLInputElement;
  groupButton.addEventListener('mousedown', () => {
    void (async () => {
      await handleGroupClick();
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
      const documents = await fetchPage(colName, false, PAGE_SIZE, true, true);
      let fields = new Array<string>();
      if (documents) {
        fields = getFieldNamesFromDocuments(documents);
      }
      handleCollectionClick(documents, fields);
    })();
  });
}
main().catch(console.error);
