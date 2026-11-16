#!/usr/bin/env node
/**
 * Generate Org-Chat icons from resources/icons/icon.svg.
 * Requires existing sharp dependency and (on macOS) system iconutil.
 * Outputs icon + unread badge variants for Windows/macOS/Linux and landing.
 * Does NOT modify sessions, API credentials or E2EE bridge binaries.
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const svg = readFileSync(join(root, "resources/icons/icon.svg"), "utf8");
const badgedSvg = svg.replace("</svg>", `
  <!-- Tiny unread indicator stays visible in the macOS menu bar and taskbar. -->
  <circle cx="821" cy="202" r="112" fill="#FFFFFF"/>
  <circle cx="821" cy="202" r="87" fill="#F04452"/>
</svg>`);
if (badgedSvg === svg) throw new Error("SVG missing closing tag");

const cache = new Map();
async function png(size, unread = false) {
  const key = size + ":" + unread;
  if (!cache.has(key)) {
    const data = Buffer.from(unread ? badgedSvg : svg);
    const bytes = await sharp(data, { density: 128 }).resize(size, size).png().toBuffer();
    const metadata = await sharp(bytes).metadata();
    if (metadata.width !== size || metadata.height !== size) throw new Error("Icon size mismatch");
    cache.set(key, bytes);
  }
  return cache.get(key);
}
function write(rel, bytes) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, bytes);
}
async function ico(sizes, unread = false) {
  const images = await Promise.all(sizes.map(size => png(size, unread)));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, index) => {
    const at = 6 + index * 16;
    header.writeUInt8(size === 256 ? 0 : size, at);
    header.writeUInt8(size === 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(images[index].length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += images[index].length;
  });
  return Buffer.concat([header, ...images]);
}

for (const rel of [
  "resources/icons/icon.png",
  "public/icon.png",
  "src/logo/icon.png",
  "landing/src/logo/icon.png",
  "landing/public/icon.png",
]) write(rel, await png(1024));

write("resources/icons/icon_128.png", await png(128));
write("resources/icons/icon_dot.png", await png(1024, true));
write("resources/icons/icon_dot_128.png", await png(128, true));
write("resources/icons/icon.ico", await ico([16, 24, 32, 48, 64, 128, 256]));
write("resources/icons/icon_128.ico", await ico([16, 24, 32, 48, 64, 128]));
write("resources/icons/icon_dot.ico", await ico([16, 24, 32, 48, 64, 128, 256], true));
write("resources/icons/icon_dot_128.ico", await ico([16, 24, 32, 48, 64, 128], true));

if (process.platform === "darwin") {
  const temp = mkdtempSync(join(tmpdir(), "orgchat-icon-"));
  const dir = join(temp, "OrgChat.iconset");
  mkdirSync(dir);
  try {
    for (const [size, name] of [
      [16, "icon_16x16.png"], [32, "icon_16x16@2x.png"],
      [32, "icon_32x32.png"], [64, "icon_32x32@2x.png"],
      [128, "icon_128x128.png"], [256, "icon_128x128@2x.png"],
      [256, "icon_256x256.png"], [512, "icon_256x256@2x.png"],
      [512, "icon_512x512.png"], [1024, "icon_512x512@2x.png"],
    ]) writeFileSync(join(dir, name), await png(size));
    const result = spawnSync("/usr/bin/iconutil", ["-c", "icns", "-o", join(root, "resources/icons/icon.icns"), dir], { encoding: "utf8" });
    if (result.status !== 0) throw new Error("iconutil: " + (result.stderr || result.stdout));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
} else console.warn("macOS .icns regeneration needs iconutil on a Mac.");
console.log("Org-Chat icons regenerated from resources/icons/icon.svg");
