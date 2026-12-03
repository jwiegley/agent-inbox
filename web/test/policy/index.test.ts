// P10 and P5, read from the index as it is written: no translation invited,
// one module script, nothing inline and nothing from another origin; the two
// theme-color metas of 9.1, which hold the tokens' two page colours; and the
// three links: 9.1's two, the manifest's and the touch icon's, and the tab's
// icon (W7's Task 29).
import { describe, expect, it } from "vitest";
import { decl, parseTokens } from "../support/css";
import { listFiles, readText } from "../support/node";
import { scanHtml, scriptsOf } from "./scan";

describe("index.html (P10, P5)", () => {
  it("the index invites no translation and loads one module (P10, P5)", () => {
    const html = readText("index.html");
    expect(html).toMatch(/<html lang="en" translate="no">/);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="google" content="notranslate">');
    expect(html).toContain('<meta name="inbox-bundle" content="__INBOX_BUNDLE_ID__">');
    expect(html.split("__INBOX_BUNDLE_ID__").length).toBe(2);                 // once
    expect(scriptsOf(html)).toEqual(['<script type="module" src="/src/main.tsx">']);
    expect(html).toContain("<title>Inbox</title>");
    expect(scanHtml("index.html", html)).toEqual([]);
  });

  // The foundation's index held no link at all. It held two since the
  // manifest (9.1), the manifest's and the touch icon's, and holds three
  // since W7's Task 29: the tab's icon, the manifest's own 192-pixel one,
  // without which a whole browser asks for `/favicon.ico` at every load and
  // hera, which serves no such path, answers 401. In that order, each a path
  // of the gateway's own origin that it serves unsigned, and no fourth in
  // any case of its letters. A style sheet is the build's to link, and
  // nothing is loaded ahead.
  it("theIndexLinksTheManifestTheTouchIconAndTheTabsIconAndNothingElse", () => {
    const html = readText("index.html");
    expect(html.match(/<link\b[^>]*>/g)).toEqual(['<link rel="manifest" href="/manifest.webmanifest">', '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">',
      '<link rel="icon" href="/icons/icon-192.png">']);
    expect(html.match(/<link\b/gi)).toHaveLength(3);
    expect(html.indexOf("<link")).toBeGreaterThan(html.indexOf("<head>"));
    expect(html.lastIndexOf("<link")).toBeLessThan(html.indexOf("</head>"));
    // The tab's icon is a file of the build, one of those the manifest names.
    expect(listFiles("public")).toContain("icons/icon-192.png");
    expect(readText("public/manifest.webmanifest")).toContain('"src":"/icons/icon-192.png"');
    // A fourth link is found, whatever its case.
    for (const planted of ['<link rel="stylesheet" href="/x.css">', '<LINK rel="icon" href="/icons/icon-512.png">'])
      expect(html.replace("</head>", planted + "\n</head>").match(/<link\b/gi), planted).toHaveLength(4);
  });

  it("the two theme-color metas are the tokens' page colours (9.1, A2.2)", () => {
    const html = readText("index.html");
    const t = parseTokens(readText("src/styles/tokens.css"));
    expect(html).toContain('<meta name="theme-color" media="(prefers-color-scheme: light)" content="' + t.light["--bg"] + '">');
    expect(html).toContain('<meta name="theme-color" media="(prefers-color-scheme: dark)" content="' + t.dark["--bg"] + '">');
    expect(html.match(/name="theme-color"/g)).toHaveLength(2);
  });

  // The index says which schemes the page has before any sheet has come, so that the engine's own canvas is the system's scheme from the first
  // frame and a dark page does not begin white (audit 3, row 9). It names both, as the tokens' root does, and stands in the head before every link.
  it("theIndexNamesBothColourSchemesBeforeAnySheetArrives", () => {
    const html = readText("index.html");
    expect(html.match(/<meta name="color-scheme"[^>]*>/g)).toEqual(['<meta name="color-scheme" content="light dark">']);
    expect(decl(readText("src/styles/tokens.css"), ":root", "color-scheme")).toBe("light dark");
    expect(html.indexOf('<meta name="color-scheme"')).toBeGreaterThan(html.indexOf("<head>"));
    expect(html.indexOf('<meta name="color-scheme"')).toBeLessThan(html.indexOf("<link"));
  });

  // HTML reads the names of its elements and attributes without regard to
  // case, so what the index may not hold is found in any case (P5 of the
  // closing wave; the same two functions read the index the build emits).
  it("whatTheIndexMayNotHoldIsFoundWhateverTheCaseOfItsLetters", () => {
    const clean = readText("index.html");
    const planted = (line: string): string => clean.replace("<body>\n", "<body>\n" + line + "\n");
    expect(planted("<p>")).not.toBe(clean);
    const cases: [string, string][] = [
      ["<style>p{}</style>", "style"], ["<STYLE>p{}</STYLE>", "style"], ['<p style="color:red">', "style"], ['<p STYLE = "color:red">', "style"],
      ['<body onload="x()">', "handler"], ['<body onLoad="x()">', "handler"], ['<img src="/a.png"\nONERROR="x()">', "handler"],
      ['<img src="https://cdn.example/a.png">', "origin"], ['<img src="HTTP://cdn.example/a.png">', "origin"],
      ['<base href="/x/">', "base"], ['<BASE href="/x/">', "base"], ['<iframe src="/x">', "iframe"], ['<IFrame src="/x">', "iframe"],
      ['<img src="data:image/png;base64,AAAA">', "data:"], ['<img src="DATA:image/png;base64,AAAA">', "data:"],
      ['<link rel="modulepreload" href="/assets/a.js">', "modulepreload"], ['<link rel="ModulePreload" href="/assets/a.js">', "modulepreload"],
    ];
    // Each is found on the line it was planted at; a name on a line of its own is found from the white space before it.
    for (const [line, rule] of cases)
      expect(scanHtml("index.html", planted(line)), line).toEqual([{ file: "index.html", line: 17, rule }]);
    expect(scanHtml("index.html", planted('<iframe SrcDoc="x">')).map((f) => f.rule)).toEqual(["iframe", "srcdoc"]);
    for (const line of ["<script>window.x = 1;</script>", "<SCRIPT>window.x = 1;</SCRIPT>", '<Script src="/x.js"></Script>'])
      expect(scriptsOf(planted(line)), line).toHaveLength(2);
    expect(scriptsOf(planted("<SCRIPT>window.x = 1;</SCRIPT>"))[0]).toBe("<SCRIPT>window.x = 1;");
  });
});
