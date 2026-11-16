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

  // Tells the listeners only when Object.is says the value changed.
  set(next: T): void {
    if (Object.is(this.#value, next)) return;
    this.#value = next;
    // A copy, so that a listener may end a subscription while it is told; one
    // ended during the round is not told.
    for (const subscription of [...this.#subscriptions]) {
      if (this.#subscriptions.has(subscription)) subscription.listener(next);
    }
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
