import type { ShownAtTap } from "../../src/core/chat/drawn";
declare const tap: ShownAtTap;
declare function takesTap(tap: ShownAtTap | null): void;
takesTap(tap);
takesTap(null);
// @ts-expect-error an id read from anywhere is no tap (7.7 point 2)
takesTap("m-2004");
// @ts-expect-error nor is an object that only looks like one
takesTap({ shown_message_id: "m-2004" });
// @ts-expect-error nor is a copy of one
takesTap({ ...tap });
