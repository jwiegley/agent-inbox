// A file handed to John, made in the page (the design, section 8: the time
// log's export). The text becomes a Blob, the browser gives the Blob an
// address of the page's own, and an anchor that is never attached to the page
// is given that address with the file's name and clicked: the browser saves
// the file. Nothing is requested, and no string becomes markup. The address
// is given back to the browser 10 s later, once the save has taken the Blob.
//
// This is the second of the three files in which an address is set (the scan's
// rule `href`, test/policy/scan.ts), and the address is one this function
// made a line earlier: never one a session, hera or John wrote.

// What the save asks of the browser, handed in so that a test needs no page.
export interface SaveEnv {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  createAnchor(): { setAttribute(name: string, value: string): void; click(): void };
  setTimeout(fn: () => void, ms: number): unknown;
}

// How long the Blob's address lives after the click, in milliseconds.
const REVOKE_AFTER_MS = 10_000;

// The page's own: the browser's addresses for a Blob, an anchor of the document that no element holds, and the window's timer.
function pageEnv(): SaveEnv {
  return {
    createObjectURL: (blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
    createAnchor: () => document.createElement("a"),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  };
}

// Saves `text` as the file `name`, of the media type `type`.
export function saveFile(name: string, text: string, type: string, env: SaveEnv = pageEnv()): void {
  const url = env.createObjectURL(new Blob([text], { type }));
  const anchor = env.createAnchor();
  anchor.setAttribute("download", name);
  anchor.setAttribute("href", url);
  anchor.click();
  env.setTimeout(() => env.revokeObjectURL(url), REVOKE_AFTER_MS);
}
