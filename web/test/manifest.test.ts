// The web app manifest (the design's 9.1): seven fields and no colour, since
// the bar's two colours are the index's two theme-color metas. Each icon it
// names is a file under public/, which the build copies as it stands.
import { describe, expect, it } from "vitest";
import { exists, readText } from "./support/node";

const MANIFEST = '{"name":"Agent Inbox","short_name":"Inbox","id":"/","start_url":"/stream","scope":"/","display":"standalone",'
  + '"icons":[{"src":"/icons/icon-192.png","sizes":"192x192","type":"image/png"},{"src":"/icons/icon-512.png","sizes":"512x512","type":"image/png"},'
  + '{"src":"/icons/icon-maskable-512.png","sizes":"512x512","type":"image/png","purpose":"maskable"}]}\n';

describe("the manifest (9.1)", () => {
  it("theManifestIsTheDesigns", () => {                          // 9.1
    const m = JSON.parse(readText("public/manifest.webmanifest"));
    expect(m).toMatchObject({ name: "Agent Inbox", short_name: "Inbox", id: "/", start_url: "/stream", scope: "/", display: "standalone" });
    expect(Object.keys(m).sort()).toEqual(["display", "icons", "id", "name", "scope", "short_name", "start_url"]);
    expect(m.icons).toEqual([{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }]);
    for (const icon of m.icons) expect(exists("public" + icon.src), icon.src).toBe(true);
  });

  // The file is one line of compact JSON and a line feed, key for key in the order written here.
  it("theManifestIsCompactJsonAndALineFeed", () => {
    expect(readText("public/manifest.webmanifest")).toBe(MANIFEST);
    expect(JSON.stringify(JSON.parse(MANIFEST)) + "\n").toBe(MANIFEST);
  });
});
