// The icons, as data (the look-and-feel addendum, section 9): one table, a
// name to a list of shapes on a 24 by 24 grid. Each is this project's own
// drawing of the addendum's description, made for a stroke of 1.75 with round
// caps and joins; nothing here is copied, fetched or written as markup.
// Icon.tsx is the one function that draws them. A path's `d` holds absolute
// commands only, so that every number in this file is a place on the grid, a
// radius or a flag of an arc.

// One shape of an icon. A shape is stroked in the current colour; `fill`
// marks one that is filled with it as well. `part` names a shape that a sheet
// may pick out of its icon (the two triangles of `sort`).
export type Shape =
  | { t: "path"; d: string; fill?: true; part?: string }
  | { t: "circle"; cx: number; cy: number; r: number; fill?: true; part?: string }
  | { t: "rect"; x: number; y: number; w: number; h: number; rx?: number; fill?: true; part?: string }
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; part?: string };

// The names, in the addendum's order.
const NAMES = [
  "mark", "nav-inbox", "nav-history", "nav-fleet", "nav-health", "nav-settings",
  "kind-poll", "kind-yesno", "kind-chat", "kind-notice", "kind-survey",
  "reply", "chat", "pane", "undo", "copy", "filter", "search", "more", "back", "up", "down", "disclose", "send", "close", "add", "check",
  "clock", "offline", "update", "alarm", "sort", "inspector", "window", "key", "sidebar", "flag",
] as const;

export type IconName = (typeof NAMES)[number];
export const ICON_NAMES: readonly IconName[] = NAMES;

export const ICONS: { readonly [name in IconName]: readonly Shape[] } = {
  // An open tray from the front, one short line resting in it.
  "mark": [{ t: "path", d: "M4 10V18H20V10" }, { t: "line", x1: 8, y1: 14, x2: 16, y2: 14 }],
  // A shallow open box with a notch in its front edge.
  "nav-inbox": [
    { t: "path", d: "M3.5 12.5L6 5.5H18L20.5 12.5" },
    { t: "path", d: "M3.5 12.5H8.5L10 15H14L15.5 12.5H20.5" },
    { t: "path", d: "M3.5 12.5V18.5H20.5V12.5" },
  ],
  // A clock face with a counter-clockwise arrow round its left.
  "nav-history": [{ t: "path", d: "M5.07 8A8 8 0 1 1 4 12" }, { t: "path", d: "M4.5 4V8H8.5" }, { t: "path", d: "M12 7.5V12L15 14" }],
  // Three small rounded rectangles, two above one, joined.
  "nav-fleet": [
    { t: "rect", x: 3.5, y: 4, w: 7, h: 5, rx: 1.5 },
    { t: "rect", x: 13.5, y: 4, w: 7, h: 5, rx: 1.5 },
    { t: "rect", x: 8.5, y: 15, w: 7, h: 5, rx: 1.5 },
    { t: "path", d: "M7 9V12H17V9" },
    { t: "line", x1: 12, y1: 12, x2: 12, y2: 15 },
  ],
  // A pulse line crossing a rounded square.
  "nav-health": [{ t: "rect", x: 3.5, y: 3.5, w: 17, h: 17, rx: 3 }, { t: "path", d: "M3.5 12H8L10 8L13.5 16L15.5 12H20.5" }],
  // Three sliders, their knobs at different places.
  "nav-settings": [
    { t: "line", x1: 4, y1: 6.5, x2: 20, y2: 6.5 },
    { t: "line", x1: 4, y1: 12, x2: 20, y2: 12 },
    { t: "line", x1: 4, y1: 17.5, x2: 20, y2: 17.5 },
    { t: "circle", cx: 9, cy: 6.5, r: 2, fill: true },
    { t: "circle", cx: 15, cy: 12, r: 2, fill: true },
    { t: "circle", cx: 7.5, cy: 17.5, r: 2, fill: true },
  ],
  // Three short lines, the first with a tick before it.
  "kind-poll": [
    { t: "path", d: "M4 6.5L5.5 8L8 5" },
    { t: "line", x1: 11, y1: 6.5, x2: 20, y2: 6.5 },
    { t: "line", x1: 11, y1: 12, x2: 20, y2: 12 },
    { t: "line", x1: 11, y1: 17.5, x2: 20, y2: 17.5 },
  ],
  // A circle split by a vertical line, one half with a tick.
  "kind-yesno": [{ t: "circle", cx: 12, cy: 12, r: 8.5 }, { t: "line", x1: 12, y1: 3.5, x2: 12, y2: 20.5 }, { t: "path", d: "M5.5 12L7.5 14L10 10.5" }],
  // A speech bubble, its tail at the lower left.
  "kind-chat": [{ t: "path", d: "M5 5H19A1.5 1.5 0 0 1 20.5 6.5V14.5A1.5 1.5 0 0 1 19 16H10L5.5 20V16H5A1.5 1.5 0 0 1 3.5 14.5V6.5A1.5 1.5 0 0 1 5 5Z" }],
  // A lower-case i in a circle.
  "kind-notice": [{ t: "circle", cx: 12, cy: 12, r: 8.5 }, { t: "line", x1: 12, y1: 11, x2: 12, y2: 16.5 }, { t: "circle", cx: 12, cy: 7.75, r: 0.5, fill: true }],
  // A page with three ruled lines and a small corner.
  "kind-survey": [
    { t: "rect", x: 5, y: 3.5, w: 14, h: 17, rx: 2 },
    { t: "path", d: "M14.5 3.5V8H19" },
    { t: "line", x1: 8.5, y1: 11, x2: 15.5, y2: 11 },
    { t: "line", x1: 8.5, y1: 14, x2: 15.5, y2: 14 },
    { t: "line", x1: 8.5, y1: 17, x2: 13, y2: 17 },
  ],
  // An arrow that starts right, runs left and hooks down to a point.
  "reply": [{ t: "path", d: "M20 6H9A4.5 4.5 0 0 0 4.5 10.5V18" }, { t: "path", d: "M1.5 15L4.5 18L7.5 15" }],
  // Two overlapping speech bubbles.
  "chat": [{ t: "path", d: "M3.5 4.5H14.5V12.5H8L5 15V12.5H3.5Z" }, { t: "path", d: "M17 9.5H20.5V17H19V19.5L16 17H10.5V15" }],
  // A window frame with a prompt angle and a short line.
  "pane": [{ t: "rect", x: 3.5, y: 4.5, w: 17, h: 15, rx: 2 }, { t: "path", d: "M7.5 9.5L10.5 12L7.5 14.5" }, { t: "line", x1: 12.5, y1: 14.5, x2: 16.5, y2: 14.5 }],
  // A counter-clockwise arc ending in an arrowhead at the upper left.
  "undo": [{ t: "path", d: "M5 9H14A5 5 0 0 1 14 19H8" }, { t: "path", d: "M8.5 5.5L5 9L8.5 12.5" }],
  // Two overlapping rounded sheets.
  "copy": [
    { t: "rect", x: 8.5, y: 8.5, w: 12, h: 12, rx: 2 },
    { t: "path", d: "M5.5 15.5H5A1.5 1.5 0 0 1 3.5 14V5A1.5 1.5 0 0 1 5 3.5H14A1.5 1.5 0 0 1 15.5 5V5.5" },
  ],
  // Three centred lines, each shorter than the one above.
  "filter": [{ t: "line", x1: 4, y1: 7, x2: 20, y2: 7 }, { t: "line", x1: 7, y1: 12, x2: 17, y2: 12 }, { t: "line", x1: 10, y1: 17, x2: 14, y2: 17 }],
  // A lens with its handle to the lower right.
  "search": [{ t: "circle", cx: 10.5, cy: 10.5, r: 6.5 }, { t: "line", x1: 15.5, y1: 15.5, x2: 20.5, y2: 20.5 }],
  // Three dots in a row.
  "more": [{ t: "circle", cx: 5.5, cy: 12, r: 0.75, fill: true }, { t: "circle", cx: 12, cy: 12, r: 0.75, fill: true }, { t: "circle", cx: 18.5, cy: 12, r: 0.75, fill: true }],
  // A chevron pointing left.
  "back": [{ t: "path", d: "M14.5 5.5L8 12L14.5 18.5" }],
  // A chevron pointing up.
  "up": [{ t: "path", d: "M5.5 14.5L12 8L18.5 14.5" }],
  // A chevron pointing down.
  "down": [{ t: "path", d: "M5.5 9.5L12 16L18.5 9.5" }],
  // A chevron pointing right; a sheet turns it down where its control is open.
  "disclose": [{ t: "path", d: "M9.5 5.5L16 12L9.5 18.5" }],
  // An arrow pointing up from a short base line.
  "send": [{ t: "line", x1: 12, y1: 16, x2: 12, y2: 4.5 }, { t: "path", d: "M7 9.5L12 4.5L17 9.5" }, { t: "line", x1: 7, y1: 20, x2: 17, y2: 20 }],
  // Two crossing lines.
  "close": [{ t: "line", x1: 6, y1: 6, x2: 18, y2: 18 }, { t: "line", x1: 18, y1: 6, x2: 6, y2: 18 }],
  // A plus.
  "add": [{ t: "line", x1: 12, y1: 5, x2: 12, y2: 19 }, { t: "line", x1: 5, y1: 12, x2: 19, y2: 12 }],
  // A tick.
  "check": [{ t: "path", d: "M4.5 12.5L9.5 17.5L19.5 6.5" }],
  // A clock face with hands at ten past ten.
  "clock": [{ t: "circle", cx: 12, cy: 12, r: 8.5 }, { t: "path", d: "M8.5 9L12 12L15.5 9" }],
  // A cloud with a slash through it.
  "offline": [
    { t: "path", d: "M7 18.5A4 4 0 0 1 6.5 10.55A5.5 5.5 0 0 1 17.2 9.6A4.5 4.5 0 0 1 17 18.5Z" },
    { t: "line", x1: 4, y1: 3.5, x2: 20, y2: 20.5 },
  ],
  // A downward arrow entering a tray.
  "update": [{ t: "line", x1: 12, y1: 3.5, x2: 12, y2: 13.5 }, { t: "path", d: "M8 9.5L12 13.5L16 9.5" }, { t: "path", d: "M4 14V19.5H20V14" }],
  // A triangle with an exclamation line and dot.
  "alarm": [{ t: "path", d: "M12 3.5L21 19.5H3Z" }, { t: "line", x1: 12, y1: 9.5, x2: 12, y2: 14 }, { t: "circle", cx: 12, cy: 16.75, r: 0.5, fill: true }],
  // A small triangle up and one down, of which a table's head shows one.
  "sort": [{ t: "path", d: "M12 4.5L16 10H8Z", fill: true, part: "up" }, { t: "path", d: "M12 19.5L8 14H16Z", fill: true, part: "down" }],
  // A window with a filled column at its right.
  "inspector": [{ t: "rect", x: 3.5, y: 4.5, w: 17, h: 15, rx: 2 }, { t: "rect", x: 14.5, y: 4.5, w: 6, h: 15, rx: 2, fill: true }],
  // A square with an arrow leaving its upper right corner.
  "window": [
    { t: "path", d: "M11 5.5H6.5A2 2 0 0 0 4.5 7.5V17.5A2 2 0 0 0 6.5 19.5H16.5A2 2 0 0 0 18.5 17.5V13" },
    { t: "path", d: "M14.5 3.5H20.5V9.5" },
    { t: "line", x1: 20.5, y1: 3.5, x2: 12, y2: 12 },
  ],
  // A round bow with a notched blade.
  "key": [
    { t: "circle", cx: 8, cy: 12, r: 4.5 },
    { t: "line", x1: 12.5, y1: 12, x2: 21, y2: 12 },
    { t: "line", x1: 17, y1: 12, x2: 17, y2: 15.5 },
    { t: "line", x1: 20, y1: 12, x2: 20, y2: 14.5 },
  ],
  // A window with a filled column at its left: the navigation, shown and hidden (J102).
  "sidebar": [{ t: "rect", x: 3.5, y: 4.5, w: 17, h: 15, rx: 2 }, { t: "rect", x: 3.5, y: 4.5, w: 6, h: 15, rx: 2, fill: true }],
  // A pennant with a notched end on its staff (J272).
  "flag": [{ t: "line", x1: 6.5, y1: 3.5, x2: 6.5, y2: 20.5 }, { t: "path", d: "M6.5 4.5H18.5L15.5 9L18.5 13.5H6.5" }],
};
