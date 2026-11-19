// The theme John chose, put on the page (the look's addendum, 2.2): `system`
// leaves the scheme to the device, and `light` or `dark` fixes it by the
// attribute `data-theme` on the root. The two theme-color metas of the index
// follow: under a fixed choice both hold the page's own background, and under
// `system` they hold again the two values the index wrote, one for each scheme.
// The choice is the key `theme` of the settings (store/settings.ts). The page
// is reached through a port, since core names nothing of the DOM (the design,
// 7.1); the browser's side is ui/theme.ts.
import { Cell } from "../observe";
import type { SettingsStore, Theme } from "../store/settings";

export interface ThemePort {
  setTheme(theme: "light" | "dark" | null): void;       // the root's data-theme, set or removed
  pageColour(): string;                                  // the root's computed background colour, as the browser writes it
  metaContents(): string[];                              // the content of each theme-color meta, in document order
  setMetaContents(contents: readonly string[]): void;
}

export class ThemeController {
  readonly #port: ThemePort;
  readonly #store: Pick<SettingsStore, "read" | "write">;
  // What the metas held when the controller was made: the system's two values.
  readonly #systemMetas: readonly string[];

  // The theme the page shows. It is `system` until start() has read the choice.
  readonly theme = new Cell<Theme>("system");

  // Keeps the metas' contents as the system's values, and applies nothing.
  constructor(port: ThemePort, store: Pick<SettingsStore, "read" | "write">) {
    this.#port = port;
    this.#store = store;
    this.#systemMetas = [...port.metaContents()];
  }

  // Applies the theme the settings hold, and sets the cell. Settings that
  // cannot be read are `system`: this never rejects for the store's sake.
  async start(): Promise<void> {
    let theme: Theme = "system";
    try {
      theme = (await this.#store.read()).theme;
    } catch {
      // No choice can be read, so the device's scheme stands.
    }
    this.#show(theme);
  }

  // Applies `theme` and sets the cell at once, then keeps it: the settings are
  // read and written back whole with their theme changed. Where they cannot be
  // read or written the page stays as chosen, and this rejects.
  async choose(theme: Theme): Promise<void> {
    this.#show(theme);
    const kept = await this.#store.read();
    await this.#store.write({ ...kept, theme });
  }

  // start() again, for a page told that another tab changed the setting.
  reload(): Promise<void> {
    return this.start();
  }

  // Puts `theme` on the page, then sets the cell. Under a fixed choice the
  // attribute is set first, since the page's colour is read under it, and that
  // one colour goes to every meta.
  #show(theme: Theme): void {
    if (theme === "system") {
      this.#port.setTheme(null);
      this.#port.setMetaContents(this.#systemMetas);
    } else {
      this.#port.setTheme(theme);
      const colour = this.#port.pageColour();
      this.#port.setMetaContents(this.#systemMetas.map(() => colour));
    }
    this.theme.set(theme);
  }
}
