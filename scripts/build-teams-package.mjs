// Builds the Microsoft Teams app package (manifest.json + two icons, zipped).
//
//   node scripts/build-teams-package.mjs
//
// Reads CLIENT_ID and NEXT_PUBLIC_BASE_URL from .env.local (or the environment)
// and writes teams-package/office-checklist-teams.zip. Upload that zip in Teams:
// Apps > Manage your apps > Upload an app > Upload a custom app.
//
// No dependencies: icons are drawn and the zip is written with Node built-ins.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "teams-package");

// ---------------------------------------------------------------- config ----

function loadEnvFile(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

const fileEnv = { ...loadEnvFile(path.join(root, ".env")), ...loadEnvFile(path.join(root, ".env.local")) };
const get = (k) => (process.env[k] ?? fileEnv[k] ?? "").trim();

const clientId = get("CLIENT_ID");
const baseUrl = get("NEXT_PUBLIC_BASE_URL").replace(/\/+$/, "");

const problems = [];
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) {
  problems.push("CLIENT_ID is missing or not a GUID (the Entra application (client) ID).");
}
if (!/^https:\/\/[^/\s]+$/i.test(baseUrl) || /localhost|127\.0\.0\.1/i.test(baseUrl)) {
  problems.push("NEXT_PUBLIC_BASE_URL must be a public https URL (no path), e.g. https://example.vercel.app.");
}
if (problems.length) {
  console.error("Cannot build the Teams package:\n  - " + problems.join("\n  - "));
  process.exit(1);
}

const domain = new URL(baseUrl).host;

// -------------------------------------------------------------- manifest ----

const manifest = {
  $schema: "https://developer.microsoft.com/json-schemas/teams/v1.17/MicrosoftTeams.schema.json",
  manifestVersion: "1.17",
  version: get("TEAMS_APP_VERSION") || "1.0.0",
  id: clientId,
  developer: {
    name: get("TEAMS_DEVELOPER_NAME") || "Office Checklist",
    websiteUrl: baseUrl,
    privacyUrl: baseUrl,
    termsOfUseUrl: baseUrl,
  },
  name: { short: "Office Checklist", full: "Office Checklist 退勤チェック" },
  description: {
    short: "退勤チェックリストの承認とリマインダーをチャンネルに届けます。",
    full:
      "Office Checklist は、最後に退勤する人が入力したチェックリストを管理者が承認するためのアプリです。" +
      "提出内容の承認依頼、セキュリティログ、未提出のリマインダーを Teams のチャンネルに投稿します。",
  },
  icons: { color: "color.png", outline: "outline.png" },
  accentColor: "#0F6CBD",
  bots: [
    {
      botId: clientId,
      scopes: ["team", "groupChat"],
      isNotificationOnly: false,
      supportsFiles: false,
    },
  ],
  permissions: ["identity", "messageTeamMembers"],
  validDomains: [domain],
};

// ----------------------------------------------------------------- icons ----

function crc32(buf) {
  return zlib.crc32(buf) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Encode RGBA pixels (Uint8Array, w*h*4) as a PNG. */
function encodePng(w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// Distance from point p to segment ab.
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Draw a check mark. `size` is the canvas edge; coordinates are in 0..1.
 * Anti-aliased by supersampling the coverage of a stroked polyline.
 */
function drawCheck(size, { background, stroke, strokeWidth, roundedBg }) {
  const px = new Uint8Array(size * size * 4);
  const pts = [[0.26, 0.54], [0.44, 0.71], [0.75, 0.32]];
  const SS = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bg = 0, fg = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x + (sx + 0.5) / SS) / size;
          const v = (y + (sy + 0.5) / SS) / size;
          if (roundedBg) {
            // Rounded square covering the whole canvas.
            const r = 0.18, cx = Math.min(Math.max(u, r), 1 - r), cy = Math.min(Math.max(v, r), 1 - r);
            if (Math.hypot(u - cx, v - cy) <= r) bg++;
          }
          const d = Math.min(
            distToSegment(u, v, ...pts[0], ...pts[1]),
            distToSegment(u, v, ...pts[1], ...pts[2]),
          );
          if (d <= strokeWidth / 2) fg++;
        }
      }
      const n = SS * SS;
      const a = (i) => i / n;
      // Composite stroke over background.
      const bgA = background ? a(bg) : 0;
      const fgA = a(fg);
      const outA = fgA + bgA * (1 - fgA);
      const o = (y * size + x) * 4;
      if (outA > 0) {
        for (let c = 0; c < 3; c++) {
          const b = background ? background[c] : 0;
          px[o + c] = Math.round((stroke[c] * fgA + b * bgA * (1 - fgA)) / outA);
        }
      }
      px[o + 3] = Math.round(outA * 255);
    }
  }
  return encodePng(size, size, px);
}

// Teams requires: color icon 192x192 (full colour), outline icon 32x32
// (white or transparent only, on a transparent background).
const colorPng = drawCheck(192, {
  background: [0x0f, 0x6c, 0xbd],
  stroke: [255, 255, 255],
  strokeWidth: 0.12,
  roundedBg: true,
});
const outlinePng = drawCheck(32, {
  background: null,
  stroke: [255, 255, 255],
  strokeWidth: 0.16,
  roundedBg: false,
});

// ------------------------------------------------------------------- zip ----

function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  // Fixed DOS timestamp (2026-01-01 00:00) keeps the output reproducible.
  const dosTime = 0, dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(useDeflate ? 8 : 0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

// ----------------------------------------------------------------- write ----

fs.mkdirSync(outDir, { recursive: true });
const manifestJson = JSON.stringify(manifest, null, 2) + "\n";
const files = [
  { name: "manifest.json", data: Buffer.from(manifestJson, "utf8") },
  { name: "color.png", data: colorPng },
  { name: "outline.png", data: outlinePng },
];
// Loose copies make it easy to inspect or edit before zipping by hand.
for (const f of files) fs.writeFileSync(path.join(outDir, f.name), f.data);
const zipPath = path.join(outDir, "office-checklist-teams.zip");
fs.writeFileSync(zipPath, zip(files));

console.log(`Teams app package written: ${path.relative(root, zipPath)}`);
console.log(`  app / bot id : ${clientId}`);
console.log(`  valid domain : ${domain}`);
console.log(`  endpoint     : ${baseUrl}/api/teams/activities  (set this as the bot's messaging endpoint)`);
