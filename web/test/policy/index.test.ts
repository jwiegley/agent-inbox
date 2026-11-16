// P10 and P5, read from the index as it is written: no translation invited,
// one module script, nothing inline and nothing from another origin.
import { describe, expect, it } from "vitest";
import { readText } from "../support/node";

describe("index.html (P10, P5)", () => {
  it("the index invites no translation and loads one module (P10, P5)", () => {
    const html = readText("index.html");
    expect(html).toMatch(/<html lang="en" translate="no">/);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="google" content="notranslate">');
    expect(html).toContain('<meta name="inbox-bundle" content="__INBOX_BUNDLE_ID__">');
    expect(html.split("__INBOX_BUNDLE_ID__").length).toBe(2);                 // once
    expect(html.match(/<script\b[^>]*>/g)).toEqual(['<script type="module" src="/src/main.tsx">']);
    expect(html).toContain("<title>Inbox</title>");
    for (const never of [/<style\b/, /\sstyle=/, /\son[a-z]+=/, /https?:\/\//, /<base\b/, /<link\b/, /<iframe\b/, /srcdoc/])
      expect(html).not.toMatch(never);
  });
});
