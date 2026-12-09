import type { MessageBody, ResendBody } from "../../src/core/net/endpoints";
const whole: MessageBody = { message_id: "m", text: "t", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null, park: false };
// @ts-expect-error the key is never left out of a message (7.7 point 5)
const without: MessageBody = { message_id: "m", text: "t", as_command: false, confirm: null, hold_ms: 0, park: false };
// @ts-expect-error nor is `park`, which a message says true or false (CC-180)
const unparked: MessageBody = { message_id: "m", text: "t", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null };
const wholeAgain: ResendBody = { resend_id: "r", hold_ms: 0, shown_message_id: null };
// @ts-expect-error nor out of a Send again
const again: ResendBody = { resend_id: "r", hold_ms: 0 };
// @ts-expect-error and undefined is no null
const undef: MessageBody = { ...whole, shown_message_id: undefined };
void [whole, without, unparked, wholeAgain, again, undef];
