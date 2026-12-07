import { crc32 } from "./strips.mjs";

/** The PNG with a tEXt chunk holding `n` after its header chunk. */
function stampPng(png, n) {
  const body = Buffer.concat([Buffer.from("tEXt"), Buffer.from(`mcp-apps-cli\0${n}`, "latin1")]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(body.length - 4, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  const afterHeader = 8 + 25; // signature, then IHDR: length, type, 13 bytes, CRC
  return Buffer.concat([png.subarray(0, afterHeader), chunk, png.subarray(afterHeader)]);
}
// Pi can put Chrome's original base64 directly on the terminal. A forced
// repaint of the same image still needs different bytes on iTerm2.
export function inlineImagePng(png, stamp, repeat) {
  if (typeof png === "string" && !repeat) return png;
  const bytes = typeof png === "string" ? Buffer.from(png, "base64") : png;
  return stampPng(bytes, stamp).toString("base64");
}
