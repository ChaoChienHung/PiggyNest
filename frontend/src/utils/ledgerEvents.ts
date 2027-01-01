/** Asks the open page to add an entry its own way; a page that does calls preventDefault. */
export const ADD_ENTRY_EVENT = 'piggynest:add-entry';
/** Announces that entries changed, so counts outside the page can follow. */
export const LEDGER_CHANGED_EVENT = 'piggynest:ledger-changed';

/** True when the open page opened its own form. */
export const requestAddEntry = () =>
    !window.dispatchEvent(new Event(ADD_ENTRY_EVENT, { cancelable: true }));

export const announceLedgerChange = () => window.dispatchEvent(new Event(LEDGER_CHANGED_EVENT));
