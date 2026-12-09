import fs from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";

const EXTENSION_FOLDER_NAME = "KS-Driver-Print-Extension";
const EXTENSION_FILES = [
  "manifest.json",
  "driver-print.js",
  "description-autocomplete.js",
  "styles.css",
  "icon16.png",
  "icon48.png",
  "icon128.png",
  "README.md",
] as const;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds an uncompressed (STORE method 0) ZIP archive buffer with zero external dependencies.
 */
function buildZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const dataBuf = entry.data;
    const sum = crc32(dataBuf);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // compression method: STORE
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(sum, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, dataBuf);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // STORE
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(sum, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

async function readExtensionBundle() {
  const baseDir = path.join(process.cwd(), "chrome-extension");
  const rawFiles = await Promise.all(
    EXTENSION_FILES.map(async (name) => {
      const data = await fs.readFile(path.join(baseDir, name));
      const isBinary = name.toLowerCase().endsWith(".png");
      return {
        name,
        data,
        encoding: (isBinary ? "base64" : "utf8") as "base64" | "utf8",
        content: data.toString(isBinary ? "base64" : "utf8"),
      };
    })
  );

  const manifestFile = rawFiles.find((f) => f.name === "manifest.json");
  let version = "1.0.0";
  if (manifestFile) {
    const parsed = JSON.parse(manifestFile.content) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      version = parsed.version.trim();
    }
  }

  return { folderName: EXTENSION_FOLDER_NAME, version, rawFiles };
}

export async function GET(request: NextRequest) {
  try {
    const bundle = await readExtensionBundle();
    const format = request.nextUrl.searchParams.get("format");

    if (format === "json") {
      return Response.json(
        {
          folderName: bundle.folderName,
          version: bundle.version,
          files: bundle.rawFiles.map((f) => ({
            name: f.name,
            content: f.content,
            encoding: f.encoding,
          })),
        },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        }
      );
    }

    const zipBuffer = buildZipBuffer(
      bundle.rawFiles.map((f) => ({
        name: `${bundle.folderName}/${f.name}`,
        data: f.data,
      }))
    );

    const safeVersion = bundle.version.replace(/[^A-Za-z0-9._-]/g, "");
    return new Response(new Uint8Array(zipBuffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${bundle.folderName}-v${safeVersion}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to package chrome-extension files.",
      },
      { status: 500 }
    );
  }
}
