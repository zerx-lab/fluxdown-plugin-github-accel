// 确定性打包：把 manifest.json + resolve.js 打成 dist/github-accel-<version>.fxplug。
// 零依赖、纯 Node。ZIP 用 STORE（不压缩）+ 固定时间戳（取 manifest 版本无关的常量），
// 同样的输入字节永远得到同样的 .fxplug —— contentHash 可复现（node scripts/pack.mjs）。
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const FILES = ["manifest.json", "resolve.js"]; // 字典序，保证条目顺序稳定
const DOS_DATE = ((2026 - 1980) << 9) | (7 << 5) | 17; // 2026-07-17（固定，勿随意改动）
const DOS_TIME = 0;

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const le16 = (v) => Buffer.from([v & 0xff, (v >> 8) & 0xff]);
const le32 = (v) => Buffer.from([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);

const version = JSON.parse(readFileSync(`${ROOT}/manifest.json`, "utf8")).version;
const chunks = [];
const central = [];
let offset = 0;
for (const name of FILES) {
  const data = readFileSync(`${ROOT}/${name}`);
  const crc = crc32(data);
  const nameB = Buffer.from(name, "utf8");
  central.push({ crc, size: data.length, nameB, off: offset });
  for (const c of [
    le32(0x04034b50), le16(20), le16(0), le16(0), le16(DOS_TIME), le16(DOS_DATE),
    le32(crc), le32(data.length), le32(data.length), le16(nameB.length), le16(0), nameB, data,
  ]) {
    chunks.push(c);
    offset += c.length;
  }
}
const cdStart = offset;
for (const { crc, size, nameB, off } of central) {
  for (const c of [
    le32(0x02014b50), le16(20), le16(20), le16(0), le16(0), le16(DOS_TIME), le16(DOS_DATE),
    le32(crc), le32(size), le32(size), le16(nameB.length), le16(0), le16(0),
    le16(0), le16(0), le32(0), le32(off), nameB,
  ]) {
    chunks.push(c);
    offset += c.length;
  }
}
chunks.push(
  le32(0x06054b50), le16(0), le16(0), le16(central.length), le16(central.length),
  le32(offset - cdStart), le32(cdStart), le16(0),
);

const zip = Buffer.concat(chunks);
mkdirSync(`${ROOT}/dist`, { recursive: true });
const out = `${ROOT}/dist/github-accel-${version}.fxplug`;
writeFileSync(out, zip);
const hash = createHash("sha256").update(zip).digest("hex");
console.log(`dist/github-accel-${version}.fxplug  ${zip.length} bytes`);
console.log(`contentHash: sha256:${hash}`);
