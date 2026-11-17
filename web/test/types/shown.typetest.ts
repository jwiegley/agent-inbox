import type { Item } from "../../src/core/wire/item";
import type { Shown } from "../../src/core/item/copies";
declare const stored: Item;
declare const shown: Shown<Item>;
declare function takesShown(version: Shown<Item>): void;
takesShown(shown);
// @ts-expect-error a stored item is no shown version (7.6 item 4)
takesShown(stored);
// @ts-expect-error nor is an object that only looks like one
takesShown({ item: stored });
// @ts-expect-error nor is a copy of one
takesShown({ ...shown });
