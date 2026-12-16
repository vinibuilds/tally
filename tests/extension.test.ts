import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

// Intent (new-tab ask): the extension asks for nothing beyond the new-tab override.
describe("new-tab extension manifest", () => {
  const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
  it("is Manifest V3 and overrides only the new tab", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(Object.keys(manifest.chrome_url_overrides)).toEqual(["newtab"]);
  });
  it("requests no permissions, host access or scripts", () => {
    for (const key of [
      "permissions",
      "host_permissions",
      "optional_permissions",
      "optional_host_permissions",
      "content_scripts",
      "background",
    ]) {
      expect(manifest).not.toHaveProperty(key);
    }
  });
});

// Intent (new-tab ask): "Package a zip" that can be loaded unpacked.
describe("pack:extension", () => {
  it("zips every file of extension/, byte for byte", () => {
    execFileSync(process.execPath, ["scripts/pack-extension.mjs"], { stdio: "pipe" });
    const zip = readFileSync("focus-newtab-extension.zip");
    const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = zip.readUInt16LE(eocd + 10);
    let p = zip.readUInt32LE(eocd + 16);
    const found: Record<string, Buffer> = {};
    for (let i = 0; i < count; i++) {
      const nameLen = zip.readUInt16LE(p + 28);
      const extraLen = zip.readUInt16LE(p + 30);
      const commentLen = zip.readUInt16LE(p + 32);
      const local = zip.readUInt32LE(p + 42);
      const name = zip.subarray(p + 46, p + 46 + nameLen).toString();
      const size = zip.readUInt32LE(p + 20);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      found[name] = inflateRawSync(zip.subarray(start, start + size));
      p += 46 + nameLen + extraLen + commentLen;
    }
    expect(Object.keys(found).sort()).toEqual(readdirSync("extension").sort());
    for (const [name, data] of Object.entries(found)) {
      expect(data.equals(readFileSync(`extension/${name}`))).toBe(true);
    }
  });
});
