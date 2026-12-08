import { describe, it, expect } from "vitest";
import { sha256Buffer } from "./hash.js";

describe("SHA-256", () => {
  it("identical bytes produce identical hashes", () => {
    expect(sha256Buffer(Buffer.from("FileGuard"))).toBe(sha256Buffer(Buffer.from("FileGuard")));
  });
  it("changed bytes produce changed hashes", () => {
    expect(sha256Buffer(Buffer.from("A"))).not.toBe(sha256Buffer(Buffer.from("B")));
  });
});
