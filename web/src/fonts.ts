// The page's own face at the page's start (the Agenda look's plan, stage 1;
// John's rule that nothing moves while he reads). A face that arrives after
// text is drawn would change that text's widths, its line breaks and where it
// is cut, so the page decides once, before its first drawing, which face
// that load is drawn in: it asks the browser for the bundled face as it
// starts, waits for it no longer than FACES_WAIT_MS beside the waits that
// are there already (the database, the theme), and marks the root only when
// the face came in time. The style sheet names the bundled family under that
// mark alone (styles/fonts.css), so a face that came late is used by no rule
// on that load, whatever an engine does with a face it has finished loading.
// It is in the browser's cache by then, and the next load has it in time.
//
// What decides is plain: it is handed the browser's fonts and its timers as
// ports, and test/fonts.test.ts proves it with stand-ins.

// The faces the first drawing needs, each as `document.fonts.load` takes it.
// The bundled file is one variable face for every weight, so one asks for all.
export const FIRST_FACES: readonly string[] = ['1rem "Inbox Sans"'];

// How long the first drawing waits for those faces, counted from the page's start.
export const FACES_WAIT_MS = 300;

// The root's mark of a load whose faces came in time, which fonts.css selects on.
export const FACES_ATTRIBUTE = "data-faces";
export const FACES_BUNDLED = "bundled";

// The browser's fonts, as far as this file asks them: the faces a font
// names, loaded, each with its status (`document.fonts.load`).
export interface FacePort { load(font: string): Promise<readonly { readonly status: string }[]> }

// The browser's timers, as main.tsx hands them to every module that waits.
export interface FaceTimers { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void }

// Whether every face of `faces` was loaded within `ms` of this call. It
// never rejects: no fonts to ask (`port` null), a font that names no face of
// the sheet, a face that failed to load, a load that throws and a wait that
// ran out are all `false`, and the page is drawn in its fallback.
export function facesInTime(port: FacePort | null, timers: FaceTimers, faces: readonly string[] = FIRST_FACES, ms: number = FACES_WAIT_MS): Promise<boolean> {
  if (port === null) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const settle = (inTime: boolean): void => {
      if (settled) return;
      settled = true;
      timers.clearTimeout(timer);
      resolve(inTime);
    };
    const timer = timers.setTimeout(() => settle(false), ms);
    Promise.all(faces.map(async (font) => port.load(font))).then(
      (found) => settle(found.every((list) => list.length > 0 && list.every((face) => face.status === "loaded"))),
      () => settle(false),
    );
  });
}

// The document's fonts as a port; null in a browser that gives the document none.
export function browserFaces(doc: { readonly fonts?: FacePort }): FacePort | null {
  const fonts = doc.fonts;
  return fonts !== undefined && typeof fonts.load === "function" ? { load: (font) => fonts.load(font) } : null;
}

// Marks `root` as a load whose faces came in time. It is called once, before the first drawing, and never undone.
export function markBundled(root: { setAttribute(name: string, value: string): void }): void {
  root.setAttribute(FACES_ATTRIBUTE, FACES_BUNDLED);
}
