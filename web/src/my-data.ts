// The prefixes are the ones TicketView (localStorage) and ShowFlow (sessionStorage) write.
function remove(store: () => Storage, prefix: string) {
  try {
    const storage = store();
    for (const key of Object.keys(storage)) {
      if (key.startsWith(prefix)) storage.removeItem(key);
    }
  } catch {
    // Blocked storage holds nothing to remove.
  }
}

export function forgetGuest() {
  remove(() => localStorage, 'tickets:');
  remove(() => sessionStorage, 'pass:');
}
