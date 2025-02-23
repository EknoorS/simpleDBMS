/* c8 ignore start browser */
// @author Arnaud Vauterin, Eknoor Singh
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
  handleCollectionClick,
} from './html-populators.mjs';
import { activateCollection, eventListenerAccessControl, getFieldNamesFromDocuments } from './html-util.mjs';
import { getActiveCollectionName, signalChangeSaved, getSelectedCollectionName } from './html-util.mjs';

/**
 * Main function to be run by html
 *  */
async function main() {
  const navbar = document.getElementById('navbar') as HTMLDivElement;
  const commitButton = document.getElementById('floppy-disk-icon') as HTMLInputElement;
  commitButton.addEventListener('mousedown', () => {
    void (async () => {
      await fetchCommit();
      signalChangeSaved();
    })();
  });
  navbar.appendChild(commitButton);
  const loginButton = document.getElementById('login-button') as HTMLButtonElement;

  // loginButton.addEventListener('mousedown', () => {
  //   void (async () => {
  //     const username = (document.getElementById('username') as HTMLInputElement).value;
  //     const password = (document.getElementById('password') as HTMLInputElement).value;

  //     await fetch('/login', {
  //       method: 'POST',
  //       headers: {
  //         'Content-Type': 'application/json',
  //       },
  //       body: JSON.stringify({ username, password }),
  //     });
  //     console.log('login clicked');

  //     //const result = await response.json() as LoginResponse;
  //     //alert(result.message);
  //   })();
  // });

  const registerButton = document.getElementById('register-button') as HTMLButtonElement;
  const logoutButton = document.getElementById('logout-button') as HTMLButtonElement;

  loginButton.addEventListener('mousedown', () => eventListenerAccessControl('login'));
  registerButton.addEventListener('mousedown', () => eventListenerAccessControl('register'));
  logoutButton.addEventListener('mousedown', () => eventListenerAccessControl('logout'));

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('mousedown', () => {
    const activeColName = getActiveCollectionName();
    if (!document.getElementById('next-button')) {
      void (async () => {
        const documents = await fetchDocumentsFromCollection(activeColName);
        if (documents) {
          updateView(documents);
        }
      })();
    }
  });

  const collections = await fetchCollectionNames();
  if (collections) {
    await populateCollections(collections);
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
      const documents = await fetchDocumentsFromCollection(colName);
      if (documents) {
        const fields = getFieldNamesFromDocuments(documents);
        handleCollectionClick(documents, fields);
      }
    })();
  });
}

main().catch(console.error);
