// Cell<T>: a value and its listeners.

type Subscription<T> = { readonly listener: (value: T) => void };

export class Cell<T> {
  #value: T;
  readonly #subscriptions = new Set<Subscription<T>>();

  constructor(initial: T) {
    this.#value = initial;
  }

  get(): T {
    return this.#value;
  }

  // Tells the listeners only when Object.is says the value changed. A
  // listener that throws keeps no other from the value: every listener is
  // told, and then the first error is thrown to the caller, who set the value
  // all the same.
  set(next: T): void {
    if (Object.is(this.#value, next)) return;
    this.#value = next;
    let failed = false;
    let first: unknown;
    // A copy, so that a listener may end a subscription while it is told; one
    // ended during the round is not told.
    for (const subscription of [...this.#subscriptions]) {
      if (!this.#subscriptions.has(subscription)) continue;
      try {
        subscription.listener(next);
      } catch (error) {
        if (!failed) first = error;
        failed = true;
      }
    }
    if (failed) throw first;
  }

  // Does not call the listener at once. The function returned ends the subscription.
  subscribe(listener: (value: T) => void): () => void {
    const subscription: Subscription<T> = { listener };
    this.#subscriptions.add(subscription);
    return () => {
      this.#subscriptions.delete(subscription);
    };
  }
}
