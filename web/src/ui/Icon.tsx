// The one function that draws an icon (the look-and-feel addendum, section
// 9): an svg on the table's 24 by 24 grid, stroked in the current colour, its
// children made element by element from the shapes of icons.ts. No string of
// markup, no reference to another element, no image and no icon font: Preact
// makes each element by createElementNS. The size is a class of base.css and
// the colour is the parent's. An icon is hidden from a reader of the page:
// it never stands alone, and its control has a name from lines.ts.
import type { VNode } from "preact";
import { ICONS } from "./icons";
import type { IconName, Shape } from "./icons";

export interface IconProps {
  name: IconName;
  // 1rem inside a tag and 1.5rem in the navigation; 1.25rem with neither.
  size?: "tag" | "nav";
}

// The element of one shape. A filled shape is filled with the current colour
// as well as stroked in it, and a shape with a part carries it as `data-part`.
// What a shape lacks (a fill, a part, a rectangle's corner) is undefined
// here, and Preact sets no attribute for a prop that is undefined.
function shapeElement(shape: Shape): VNode {
  const fill = shape.t !== "line" && shape.fill ? "currentColor" : undefined;
  const part = shape.part;
  switch (shape.t) {
    case "path":
      return <path d={shape.d} fill={fill} data-part={part} />;
    case "circle":
      return <circle cx={shape.cx} cy={shape.cy} r={shape.r} fill={fill} data-part={part} />;
    case "rect":
      return <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.rx} fill={fill} data-part={part} />;
    case "line":
      return <line x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} data-part={part} />;
  }
}

export function Icon({ name, size }: IconProps): VNode {
  return (
    <svg
      class={size === undefined ? "icon" : "icon icon--" + size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      data-icon={name}
    >
      {ICONS[name].map(shapeElement)}
    </svg>
  );
}
