// The comparison code of a web pairing, version 2 (the design, 5.2; E3): six
// digits over the one-time code, the new key and the page's origin. A test
// under a Swift test's name is that test in version 2's form, from the file its
// block names; vectorP2 is PairingTests.swift's comparisonCode. Every expected
// value was computed in Python (hashlib) from the design's formula, never by
// the code under test: the SHA-256 of each input stands beside its six digits.
import { describe, expect, it } from "vitest";
import { comparisonCode } from "../../../src/core/crypto/comparison";
import { GENERATOR_B64URL } from "../../support/keys";

describe("PairingTests.swift", () => {
  // Vector P2: P1's code and P1's sig_key (C12) under the design's origin, whose
  // input hashes to
  // 843dc0438dbd430ba918ffbe6356449b615404a73286b42fd06ce438ce46ab14. The second
  // line is the same code and key under the development gateway's loopback
  // origin, whose input hashes to
  // 47702aa49df7abfabbb6105a87e6157ca871fa520600fcbd962f1b1ff3700043.
  it("vectorP2", async () => {
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox.vulcan.lan")).toBe("170315");
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "http://127.0.0.1:7444")).toBe("734394");
  });
});

describe("PairingContractTests.swift", () => {
  // The input hashes to
  // 1eccbff5c60635a11d2bba1df04c53e540ccfeac538fb8def50ce8cc8425ef81.
  it("theComparisonCodeKeepsItsLeadingZeros", async () => {
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAZO", GENERATOR_B64URL, "https://inbox.vulcan.lan")).toBe("000353");
  });
});

describe("the comparison code and the page's name", () => {
  it("a page that lies about its name shows another code", async () => {
    const honest = await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox.vulcan.lan");
    for (const other of ["https://inbox.vulcan.lan/", "http://inbox.vulcan.lan", "https://inbox-dev.vulcan.lan", "https://INBOX.vulcan.lan"])
      expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, other), other).not.toBe(honest);
  });
});
