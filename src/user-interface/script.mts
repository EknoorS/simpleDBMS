// @author Arnaud Vauterin, ChatGPT
// @date 2024-12-2

import { fetchCollectionNames, fetchDocumentsFromCollection, fetchCommit } from './fetchers.mjs';
import { populateCollections, populateAddCollection, openPopup, updateView } from './html-populators.mjs';
import { getActiveCollectionName } from './html-util.mjs';

/**
 * Main function to be run by html
 *  */
async function main() {
  const navbar = document.getElementById('navbar') as HTMLDivElement;
  const commitButton = document.createElement('button');
  commitButton.classList.add('medium-button');
  commitButton.innerHTML = '<img src="images/floppy-disk.svg" id="floppy-disk-icon">';
  commitButton.addEventListener('click', () => {
    void (async () => {
      await fetchCommit();
    })();
  });
  navbar.appendChild(commitButton);

  const fieldButton = document.getElementById('lock-in') as HTMLInputElement;
  fieldButton.addEventListener('click', () => {
    const activeColName = getActiveCollectionName();
    void (async () => {
      const documents = await fetchDocumentsFromCollection(activeColName);
      if (documents) {
        updateView(documents);
      }
    })();
  });

  const collections = await fetchCollectionNames();
  if (collections) {
    populateCollections(collections);
  }

  const colAddButton = document.getElementById('add-collection') as HTMLInputElement;
  colAddButton.addEventListener('click', () => {
    openPopup();
    populateAddCollection();
  });
}
main().catch(console.error);
