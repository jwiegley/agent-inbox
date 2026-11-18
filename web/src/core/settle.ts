// How long a screen's controls wait once what they would act on has taken
// another's place on it: an item that follows the one answered on the item's
// screen, and an answer not sent that moves up under the finger in its
// review. It covers the bounce of a switch and the second tap of a hurried
// double tap; the stream's list, whose rows a mouse's double click reaches,
// keeps longer times of its own (stream/stillness.ts).
export const SETTLE_MS = 300;
