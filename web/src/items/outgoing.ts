/** Keeps track of the changes being sent to the API. */
export class Outgoing {
  /** How many have ever been made. */
  count = 0;
  readonly #sending = new Set<Promise<unknown>>();

  async track<T>(sent: Promise<T>): Promise<T> {
    this.count += 1;
    this.#sending.add(sent);
    try {
      return await sent;
    } finally {
      this.#sending.delete(sent);
    }
  }

  /** Waits until none are being sent. */
  async idle(): Promise<void> {
    while (this.#sending.size > 0) await Promise.allSettled(this.#sending);
  }
}
