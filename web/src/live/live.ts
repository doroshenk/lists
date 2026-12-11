export interface LiveClient {
  /**
   * Calls `onChange` whenever something on a list may have changed, including while there was no
   * signal. Gives back a way to stop.
   */
  watchList: (listId: string, onChange: () => void) => () => void;
  /** Likewise, for which lists the signed-in person is on. */
  watchMyLists: (userId: string, onChange: () => void) => () => void;
}
