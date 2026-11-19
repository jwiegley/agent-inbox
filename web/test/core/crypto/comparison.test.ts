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
  // Vector P2: P1's code and P1's sig_key (C12) under production's origin,
  // which is https://inbox.hera.lan since John's decision of 2026-11-18: an
  // input of 153 bytes, which hashes to
  // d3c0152d27db812f9af38b6a4a565ee01e6f4333970f21d0f0b954d6ea3ddd2a. The second
  // line is the same code and key under staging's origin, whose input hashes to
  // a4573fd355e915e0fb65b64ad98ba31baa5b738ae35adaddf2625475c719777a; the third
  // under the development gateway's loopback origin, whose input hashes to
  // 47702aa49df7abfabbb6105a87e6157ca871fa520600fcbd962f1b1ff3700043. And the
  // last is the vector as it stood until that day, under the origin production
  // then had, an input of 155 bytes that hashes to
  // 843dc0438dbd430ba918ffbe6356449b615404a73286b42fd06ce438ce46ab14: C12 keeps
  // it, since the arithmetic is the same.
  it("vectorP2", async () => {
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox.hera.lan")).toBe("648943");
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox-dev.hera.lan")).toBe("996768");
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "http://127.0.0.1:7444")).toBe("734394");
    expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox.vulcan.lan")).toBe("170315");
  });
});

describe("PairingContractTests.swift", () => {
  // A code whose input under production's origin hashes to
  // f2a5eafae59fd71d61ebb1c2ae7e05b3cd482af28f6d4de5a63e75dcea5dc9b0, and so
  // to four leading zeros.
  it("theComparisonCodeKeepsItsLeadingZeros", async () => {
    expect(await comparisonCode("day6-mTEWr8OgGabwfPEYw", GENERATOR_B64URL, "https://inbox.hera.lan")).toBe("000093");
  });
});

describe("the comparison code and the page's name", () => {
  it("a page that lies about its name shows another code", async () => {
    const honest = await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, "https://inbox.hera.lan");
    // The name written another way, staging's, and the name production had until 2026-11-18.
    for (const other of ["https://inbox.hera.lan/", "http://inbox.hera.lan", "https://inbox-dev.hera.lan", "https://INBOX.hera.lan", "https://inbox.vulcan.lan"])
      expect(await comparisonCode("day6-mTEWr8OgGabwfPAjg", GENERATOR_B64URL, other), other).not.toBe(honest);
  });
});
