/* c8 ignore start browser */
// @author Arnaud Vauterin, Ward Van Nuffelen [ChatGPT], Mats Vanhamel, Eknoor Singh
// @date 2024-3-13

import { fetchPage, fetchCommit } from './fetchers.mjs';
import type { Value } from '../simpledbms.mjs';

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
  switchPage,
  populatePopupHeader,
  AlertUser,
  clearPageDiv,
} from './html-populators.mjs';
import {
  activateCollection,
  getFieldNamesFromDocuments,
  spamDocuments,
  retrieveTransactionID,
  searchformFunction,
  showTransactionPopup,
  waitForTransactionID,
  signalChangeSaved,
  getSelectedCollectionName,
  handleTransactionButtonInitialisation,
  addFlag,
  removeFlag,
  showFlagPopup,
  storeTransactionID,
} from './html-util.mjs';
import type { commitResponse, serverResponse } from '../servermodules/server-request-responses.mjs';

document.addEventListener('DOMContentLoaded', () => {
  main().catch(console.error);
});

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
 * Main function to initialize event listeners and fetch initial data.
 */
async function main() {
  // Run this when the site loads
  if (!sessionStorage.getItem('transactionInitDone')) {
    // Set transactionID to undefined (or reset it in your logic)
    storeTransactionID(undefined);

    // Set the flag so it doesn't happen again
    sessionStorage.setItem('transactionInitDone', 'true');
  }

  addEventListenerIfExists('floppy-disk-icon', 'mousedown', () => {
    void (async () => {
      if (retrieveTransactionID() === undefined) {
        AlertUser('Error', 'No transaction ID found. Please start a transaction first.');
        return;
      }
      const result = (await fetchCommit(retrieveTransactionID())) as commitResponse;
      if (result.succesful) {
        AlertUser('Message', result.message);
        signalChangeSaved();
      }
      storeTransactionID(undefined);

      await handleTransactionButtonInitialisation();

      // empty the inner state of documents viewer
      updateView([[]], undefined);
      populateHeaderWithFields([]);
      const documentList = document.getElementById('document-list') as HTMLDivElement;
      documentList.innerHTML = '';
      const addDocumentDiv = document.getElementById('add-document-div') as HTMLDivElement;
      addDocumentDiv.innerHTML = '';
      clearPageDiv();
    })();
  });
  addEventListenerIfExists('lock-in', 'mousedown', () => {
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
  addEventListenerIfExists('add-collection', 'click', () => {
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

      if (colName.charAt(0) === '!') {
        const searchbar = document.getElementById('search-container') as HTMLInputElement;
        if (searchbar) searchbar.style.visibility = 'visible';
      } else {
        const searchbar = document.getElementById('search-container') as HTMLInputElement;
        if (searchbar) searchbar.style.visibility = 'hidden';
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
  addEventListenerIfExists('create-flag-button', 'click', () => {
    void (async () => {
      const flagName = (document.getElementById('flag-name') as HTMLInputElement).value;
      const response = await fetch(`/api/create-flag/${flagName}`, { method: 'POST' });
      if (response.ok) {
        location.reload();
      } else {
        const serverResponse = (await response.json()) as serverResponse;
        alert('Failed to create flag: ' + serverResponse.message);
      }
    })();
  });

  document.querySelectorAll('#add-flag-plus-button').forEach((button) => {
    button.addEventListener('click', () => {
      const userId = (button as HTMLElement).dataset['userId'];
      const userDiv = document.getElementById(`user-${userId}`);
      if (!userDiv) {
        console.error(`User div not found for user ID: ${userId}`);
        return;
      }
      const popup = userDiv.querySelector('#flag-popup');
      if (!popup) {
        console.error(`Popup not found for user ID: ${userId}`);
        return;
      }
      // Toggle the display of the popup
      (popup as HTMLElement).style.display = (popup as HTMLElement).style.display === 'block' ? 'none' : 'block';
    });
  });

  document.querySelectorAll('#addFlagButton').forEach((button) => {
    void (() => {
      button.addEventListener('click', () => {
        void (async () => {
          const userId = (button as HTMLElement).dataset['userId'];
          const flag = (button as HTMLElement).dataset['flag'];
          const response = await fetch(`/api/add-flag/${userId}/${flag}`, { method: 'POST' });
          if (response.ok) {
            location.reload();
          } else {
            alert('Failed to add flag: ' + response.statusText);
          }
        })();
      });
    })();
  });

  document.querySelectorAll('#removeFlagButton').forEach((button) => {
    void (() => {
      button.addEventListener('click', () => {
        void (async () => {
          const userId = (button as HTMLElement).dataset['userId'];
          const flag = (button as HTMLElement).dataset['flag'];
          const response = await fetch(`/api/remove-flag/${userId}/${flag}`, { method: 'POST' });
          if (response.ok) {
            location.reload();
          } else {
            alert('Failed to remove flag');
          }
        })();
      });
    })();
  });

  document.querySelectorAll('#makeAdminButon').forEach((button) => {
    void (() => {
      button.addEventListener('click', () => {
        void (async () => {
          const userId = (button as HTMLElement).dataset['userId'];
          const response = await fetch(`/api/make-admin/${userId}`, { method: 'POST' });
          if (response.ok) {
            location.reload();
          } else {
            alert('Failed to make user admin');
          }
        })();
      });
    })();
  });

  document.querySelectorAll('#removeAdminButon').forEach((button) => {
    void (() => {
      button.addEventListener('click', () => {
        void (async () => {
          const userId = (button as HTMLElement).dataset['userId'];
          const response = await fetch(`/api/remove-admin/${userId}`, { method: 'POST' });
          if (response.ok) {
            location.reload();
          } else {
            alert('Failed to remove user as admin');
          }
        })();
      });
    })();
  });

  addEventListenerIfExists('debug', 'mousedown', () => {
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

    const crashButton = document.createElement('button');
    crashButton.textContent = 'Crash the server';
    crashButton.addEventListener('mousedown', () => {
      fetch('/api/crash-server', { method: 'POST' }).catch(() => {});
      setTimeout(() => window.location.reload(), 100);
    });

    popupBody.appendChild(spamDocumentsButton);
    popupBody.appendChild(crashButton);
    openPopup();
  });

  addEventListenerIfExists('logout-button', 'click', () => {
    void (async () => {
      if (!(retrieveTransactionID() === undefined)) await fetchCommit(retrieveTransactionID());
      sessionStorage.clear();
    })();
  });

  // Delete flag via fetch

  document.querySelectorAll('#delete-flag').forEach((button) => {
    void (() => {
      button.addEventListener('click', () => {
        void (async () => {
          const flag = (button as HTMLElement).dataset['flag'];
          const res = await fetch(`/api/delete-flag/${flag}`, {
            method: 'POST',
          });

          if (res.ok) {
            window.location.reload(); // Refresh UI
          } else {
            alert('Failed to delete flag.');
          }
        })();
      });
    })();
  });

  addEventListenerIfExists('flag-list', 'click', (event) => {
    const target = event.target as HTMLElement;

    if (target.classList.contains('edit-flag')) {
      const flagName = target.dataset['flag'];
      const flagCard = target.closest('.flag-card');

      if (!flagCard) {
        console.error('Flag card not found');
        return;
      }

      const permissionsDiv = flagCard.querySelector('#permissions');
      if (!permissionsDiv) {
        console.error('Permissions div not found');
        return;
      }

      // Prevent duplicate form injection
      if (permissionsDiv.querySelector('#edit-flag-form')) {
        console.warn('Edit form already present');
        return;
      }

      // Select collection names
      const collectionDivs = Array.from(permissionsDiv.querySelectorAll('.collection-row'));

      const rows = collectionDivs.map((div) => (div.textContent ? div.textContent.trim() : ''));
      rows.pop(); // REMOVES THE DEFAULT ARRAY THAT IS EXPECTED TO BE THE LAST ONE BUT THAT IS NOT A VALID COLLECTION

      const collectionElements = Array.from(permissionsDiv.querySelectorAll('.collection-row'));

      const collectionMeta: { name: string; hasRead: boolean; hasWrite: boolean }[] = collectionElements.map((el) => ({
        name: el.getAttribute('data-collection-name') || '',
        hasRead: el.getAttribute('data-has-read') === 'true',
        hasWrite: el.getAttribute('data-has-write') === 'true',
      }));

      const standardDiv = flagCard.querySelector('.standard-permissions');
      const standardRead = standardDiv?.getAttribute('data-standard-read') === 'true';
      const standardWrite = standardDiv?.getAttribute('data-standard-write') === 'true';

      // Render the edit form

      if (collectionDivs.length === 0) {
        permissionsDiv.innerHTML = '<p>No collections Found.</p>';
        return;
      } else {
        permissionsDiv.innerHTML = `
          <form class="new-flag-form" id="edit-flag-form">
            <div class="permissions">
              <div class='collectionNameEditForm'><strong>Collection</strong></div>
            </div>
            <div class="collections-permissions">
            ${collectionMeta
              .map(
                (c) => `
              <div>
                <label>${c.name}</label>
                <input type="checkbox" name="read_${c.name}" ${c.hasRead ? 'checked' : ''}/> Read
                <input type="checkbox" name="write_${c.name}" ${c.hasWrite ? 'checked' : ''}/> Write
              </div>
            `,
              )
              .join('')}
            </div>


            <div class="new-flag-form">
              <div class="permissions">  
                  <div class='collectionNameEditForm'><strong>Settings</strong></div>
              </div>
              <div class='collections-permissions'>
                <div> 
                  <label>Standard permissions on new collection</label>
                  <input type="checkbox" name="standard-read" ${standardRead ? 'checked' : ''}/> Read
                  <input type="checkbox" name="standard-write" ${standardWrite ? 'checked' : ''}/> Write

                </div>

              </div>
            </div>



            <div class="flag-card-footer">
              <button type="submit" class="btn btn-black" id="edit-flag-form-button">Save Changes</button>
            </div>
          </form>
        `;

        // Attach the submit handler using delegation
        const form = permissionsDiv.querySelector('#edit-flag-form') as HTMLFormElement;
        form.addEventListener('submit', (e) => {
          void (async () => {
            e.preventDefault();

            const formData = new FormData(form);
            const updatedPermissions: Record<string, { read: boolean; write: boolean }> = {};

            rows.forEach((collection) => {
              updatedPermissions[collection] = {
                read: formData.has(`read_${collection}`),
                write: formData.has(`write_${collection}`),
              };
            });
            const standardPermissions = {
              read: formData.has('standard-read'),
              write: formData.has('standard-write'),
            };
            try {
              if (!flagName) {
                console.error('Flag name is undefined');
                return;
              }
              const response = await fetch(`/api/flags/${flagName}`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  updatedPermissions: updatedPermissions,
                  standardPermissions: standardPermissions,
                }),
              });

              if (response.ok) {
                location.reload();
              } else {
                const error = (await response.json()) as Error;
                alert('Failed to update flag: ' + error.message);
              }
            } catch (err) {
              const error = err as Error;
              alert('Error while updating flag: ' + error.message);
            }
          })();
        });
      }
    }
  });
}

declare global {
  interface Window {
    showFlagPopup: typeof showFlagPopup;
    addFlag: typeof addFlag;
    removeFlag: typeof removeFlag;
  }
}
window.showFlagPopup = showFlagPopup;
window.addFlag = addFlag;
window.removeFlag = removeFlag;
