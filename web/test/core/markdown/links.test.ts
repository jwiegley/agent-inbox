// The link rule of P3 and the one place an address is set, on the table of
// hostile links (test/fixtures/links.json); and the four tests that
// ItemTextContractTests.swift has on a context's links and its inline
// Markdown, each under its Swift name with the Swift's texts.
//
// The Swift's tests read Apple's attributed text: its links and the words
// each covers, and the characters of the whole. Here the inline reader
// (inline.ts) names every link a text writes, the link rule judges each
// destination, and a link the rule refuses is drawn as its words, which is
// what inlineText gives of its children. Three things read otherwise here
// than there, and each test says where: P3's rule takes the scheme as the
// eight characters written, so a scheme in capitals is refused; an address in
// angle brackets is read as one only when it begins https://, so another is
// text with its brackets; and a destination that holds a parenthesis is no
// link at all (the vector table's row 23), so its text stands whole.
import { describe, expect, it } from "vitest";
import { inlineText, parseInline } from "../../../src/core/markdown/inline";
import type { InlineSpan } from "../../../src/core/markdown/inline";
import { linkTarget, setLinkTarget } from "../../../src/core/markdown/links";
import { readText } from "../../support/node";

// The page's own origin in these tests.
const OWN = "https://inbox.hera.lan";

// Every link a text's inline Markdown writes, at any depth, in order: the words it covers and its destination.
function written(spans: readonly InlineSpan[]): { words: string; dest: string }[] {
  return spans.flatMap((span) => {
    if (span.type === "text" || span.type === "code") return [];
    return span.type === "link" ? [{ words: inlineText(span.children), dest: span.dest }, ...written(span.children)] : written(span.children);
  });
}

// The links of `text` that the item screen draws as links: those the rule lets through.
function links(text: string): { words: string; dest: string }[] {
  return written(parseInline(text)).filter((link) => linkTarget(link.dest, OWN) !== null);
}

// The characters of `text` as the item screen draws them, a refused link being its words.
function plain(text: string): string {
  return inlineText(parseInline(text));
}

describe("the link rule and the one place an address is set (P3)", () => {
  it("everyHostileLinkIsRefusedAndDrawnAsItsText", () => {
    const rows = JSON.parse(readText("test/fixtures/links.json")) as { dest: string; target: { href: string; host: string } | null }[];
    expect([rows.length, rows.filter((r) => r.target === null).length]).toEqual([37, 32]);
    for (const row of rows) expect(linkTarget(row.dest, OWN), JSON.stringify(row.dest)).toEqual(row.target);
    expect(linkTarget("https://inbox-dev.hera.lan/stream", "https://inbox-dev.hera.lan")).toBeNull();   // the own origin is whatever the page's is
    expect(linkTarget("http://127.0.0.1:7444/stream", "http://127.0.0.1:7444")).toBeNull();
    // The file is ASCII, and no row stands twice.
    expect(readText("test/fixtures/links.json")).toMatch(/^[\x20-\x7e\n]*$/);
    expect(new Set(rows.map((row) => row.dest)).size).toBe(37);
    // Drawn as its text: a refused destination that the inline reader takes for a link leaves the label's words, and
    // one it does not take (white space, a parenthesis, none at all) leaves the text as it was written.
    for (const row of rows.filter((r) => r.target === null)) {
      const text = "Open [the diff](" + row.dest + ") now.";
      expect(links(text), JSON.stringify(row.dest)).toEqual([]);
      const found = written(parseInline(text));
      expect(plain(text), JSON.stringify(row.dest)).toBe(found.length === 1 ? "Open the diff now." : text);
      expect(found.length <= 1 && found.every((link) => link.dest === row.dest && link.words === "the diff"), JSON.stringify(row.dest)).toBe(true);
    }
    // And an accepted one is a link to the address the URL parser wrote, with its host to draw beside it.
    for (const row of rows.filter((r) => r.target !== null)) expect(links("Open [the diff](" + row.dest + ") now."), row.dest).toEqual([{ words: "the diff", dest: row.dest }]);
  });

  it("the one place an address is set", () => {
    const anchor = { href: "", target: "", rel: "" };
    setLinkTarget(anchor, linkTarget("https://example.com/a", OWN)!);
    expect(anchor).toEqual({ href: "https://example.com/a", target: "_blank", rel: "noopener noreferrer" });
  });

  // Each clause of the rule that refuses something the others let through,
  // in turn. Two clauses are in none of them: the comparisons of the
  // result's protocol and of its hostname are a second check, which nothing
  // can reach past the eight characters and the parser (links.ts says so; the
  // fix wave's M21), so no line here shows either refusing.
  it("each clause but the second check of the protocol and the hostname refuses something the others let through", () => {
    // The eight characters as written: the URL parser would mend each of these to an https address.
    for (const dest of ["HTTPS://example.com/", "Https://example.com/", "https:/example.com", "https:example.com", "https:\\\\example.com", " https://example.com",
                        "\nhttps://example.com", "https\n://example.com", "ht\ttps://example.com"]) {
      expect(linkTarget(dest, OWN), JSON.stringify(dest)).toBeNull();
      expect(new URL(dest).href, JSON.stringify(dest)).toBe("https://example.com/");
    }
    // A host as written: the parser passes over more slashes and takes the first name of the path for the host.
    expect(linkTarget("https:///example.com/a", OWN)).toBeNull();
    expect(linkTarget("https:////inbox.hera.lan/v1/sync", OWN)).toBeNull();
    expect(new URL("https:///example.com/a").href).toBe("https://example.com/a");
    // White space, a control and a format character anywhere, which the parser strips or encodes, and a backslash, which it reads as a slash.
    for (const dest of ["https://example.com/a b", "https://example.com/\u00a0", "https://example.com/\u2028", "https://exa\tmple.com/", "https://exa\nmple.com/",
                        "https://example.com/\u0000", "https://example.com/\u007f", "https://example.com/\u009f", "https://example.com/\u00ad", "https://example.com/\u200b",
                        "https://example.com/\u202e", "https://example.com/\u2066", "https://example.com/\ufeff", "https://example.com\\@evil.example/", "https://example.com/a\\b"])
      expect(linkTarget(dest, OWN), JSON.stringify(dest)).toBeNull();
    // What the parser refuses.
    for (const dest of ["https://", "https://?a", "https://#a", "https://:443/", "https://[::1", "https://example.com:port/", "https://exa%mple.com/", "https://exa^mple.com/"]) {
      expect(linkTarget(dest, OWN), dest).toBeNull();
      expect(() => new URL(dest), dest).toThrow();
    }
    // A name or a password before the host.
    for (const dest of ["https://user:pass@example.com/", "https://user@example.com/", "https://:pass@example.com/", "https://inbox.hera.lan@example.com/"])
      expect(linkTarget(dest, OWN), dest).toBeNull();
    // The page's own origin, however it is written; another port or another name is another origin.
    for (const dest of ["https://inbox.hera.lan", "https://inbox.hera.lan/", "https://INBOX.HERA.LAN/x", "https://inbox.hera.lan:443/x", "https://inbox.hera.lan:0443/x",
                        "https://inbox.hera.lan?x", "https://inbox.hera.lan#x", "https://@inbox.hera.lan/x"])
      expect(linkTarget(dest, OWN), dest).toBeNull();
    expect(linkTarget("https://inbox.hera.lan:8443/x", OWN)).toEqual({ href: "https://inbox.hera.lan:8443/x", host: "inbox.hera.lan:8443" });
    expect(linkTarget("https://hera.lan/x", OWN)).toEqual({ href: "https://hera.lan/x", host: "hera.lan" });
    expect(linkTarget("https://inbox.hera.lan.example.com/x", OWN)).toEqual({ href: "https://inbox.hera.lan.example.com/x", host: "inbox.hera.lan.example.com" });
    // The name production had until 2026-11-18 is another origin now, as staging's is: a link to it is a link.
    expect(linkTarget("https://inbox.vulcan.lan/stream", OWN)).toEqual({ href: "https://inbox.vulcan.lan/stream", host: "inbox.vulcan.lan" });
    // The address set is the parser's, never the text's: what the text wrote loosely is written as the parser reads it.
    expect(linkTarget("https://EXAMPLE.com:443/a/../b?c%20d", OWN)).toEqual({ href: "https://example.com/b?c%20d", host: "example.com" });
    expect(linkTarget("https://[::1]:7443/x", OWN)).toEqual({ href: "https://[::1]:7443/x", host: "[::1]:7443" });
    expect(linkTarget("https://@example.com/", OWN)).toEqual({ href: "https://example.com/", host: "example.com" });
  });
});

describe("ItemTextContractTests.swift, on a context's links and its inline Markdown", () => {
  // An https link stays a link, and an address in angle brackets is one too.
  // The inline reader names all three, with the Swift's words and addresses;
  // the third, whose scheme is written in capitals, the Swift's rule lets
  // through and P3's does not.
  it("anHttpsLinkInAContextStaysALink", () => {
    const text = "See [the PR](https://example.com/newartisans/agent-inbox/pull/7), <https://example.com/a> and [b](HTTPS://Example.com/b).";
    const found = written(parseInline(text));
    expect(found.map((link) => link.words)).toEqual(["the PR", "https://example.com/a", "b"]);
    expect(found.map((link) => link.dest)).toEqual(["https://example.com/newartisans/agent-inbox/pull/7", "https://example.com/a", "HTTPS://Example.com/b"]);
    expect(found.map((link) => linkTarget(link.dest, OWN))).toEqual([
      { href: "https://example.com/newartisans/agent-inbox/pull/7", host: "example.com" }, { href: "https://example.com/a", host: "example.com" }, null]);
    expect(links(text).map((link) => link.words)).toEqual(["the PR", "https://example.com/a"]);
    expect(plain(text)).toBe("See the PR, https://example.com/a and b.");
  });

  // A link to the app's own scheme, or to another app's, is no link, and its
  // words stay as plain text. Here the page has no scheme of its own to come
  // back to: its counterpart, the page's own origin, is in the table above.
  it("noOtherLinkInAContextIsALinkAndItsWordsStay", () => {
    const refused = [
      "agentinbox://pair?v=1&lan=192.168.1.20:7443&wg=10.100.0.9:7443&pin=00&code=abc",
      "agentinbox://item/qna:2b3b5c56de32", "agentinbox://stream", "http://example.com/a",
      "shortcuts://run-shortcut?name=x", "tel:5551234", "mailto:john@example.com", "sms:5551234",
      "javascript:alert(1)", "file:///etc/hosts", "data:text/html,x", "relative/path", "https:no-host", "https:///path",
    ];
    for (const url of refused) {
      const text = "Open [the diff](" + url + ") now, or <" + url + ">.";
      expect(links(text), url).toEqual([]);
      // The Swift expects the text to begin `Open the diff now, or `. So it does here, but for the one destination
      // with a parenthesis in it, which is no link to the inline reader: its text stands as written. What follows
      // is the address in its angle brackets, which are text unless the address begins https://, and then it is a
      // link that the rule refuses, drawn as its address.
      if (url === "javascript:alert(1)") expect(plain(text), url).toBe(text);
      else if (url === "https:///path") expect(plain(text), url).toBe("Open the diff now, or https:///path.");
      else expect(plain(text), url).toBe("Open the diff now, or <" + url + ">.");
    }
  });

  it("theLinkRuleIsHttpsWithAHostAndNothingElse", () => {
    expect(linkTarget("https://example.com", OWN)).toEqual({ href: "https://example.com/", host: "example.com" });
    expect(linkTarget("https://example.com/a?b=c#d", OWN)).toEqual({ href: "https://example.com/a?b=c#d", host: "example.com" });
    expect(linkTarget("https://192.168.1.10:7443/x", OWN)).toEqual({ href: "https://192.168.1.10:7443/x", host: "192.168.1.10:7443" });
    // The Swift's rule lets a scheme in capitals through; P3's takes the eight characters as written.
    expect(linkTarget("HTTPS://EXAMPLE.COM", OWN)).toBeNull();
    for (const url of ["agentinbox://pair?x=1", "http://example.com", "https:///path", "https:example.com", "ftp://example.com", "example.com"])
      expect(linkTarget(url, OWN), url).toBeNull();
  });

  // Emphasis and inline code are read, and what a code span holds is no link.
  // (That the text is what Apple's parser gives with and without the rule has
  // no counterpart: there is one reader here, and the vector table is its.)
  it("theInlineMarkdownKeepsItsEmphasisAndCode", () => {
    const text = "**Bold**, *it* and `[x](agentinbox://pair)` stay.";
    expect(plain(text)).toBe("Bold, it and [x](agentinbox://pair) stay.");
    expect(parseInline(text)).toEqual([
      { type: "strong", children: [{ type: "text", text: "Bold" }] }, { type: "text", text: ", " }, { type: "em", children: [{ type: "text", text: "it" }] },
      { type: "text", text: " and " }, { type: "code", text: "[x](agentinbox://pair)" }, { type: "text", text: " stay." }]);
    expect(written(parseInline(text))).toEqual([]);
    expect(links(text)).toEqual([]);
  });
});
