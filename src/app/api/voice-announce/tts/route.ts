import { metric } from "@vercel/functions";
import { NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS } from "@/lib/device-session";
import { splitTextIntoTtsChunks } from "@/lib/voice-announce";

interface TtsRequestSegment {
  id: string;
  lang: "km" | "en";
  text: string;
}

interface TtsRequestBody {
  segments?: TtsRequestSegment[];
  speed?: number;
}

interface TtsResponseSegment {
  id: string;
  lang: "km" | "en";
  mimeType: "audio/mpeg";
  base64Mp3: string;
  chunkCount: number;
}

function getLangModeTag(segments: TtsRequestSegment[]): string {
  const hasKm = segments.some((s) => s.lang === "km");
  const hasEn = segments.some((s) => s.lang === "en");
  if (hasKm && hasEn) return "km_en";
  if (hasKm) return "km_only";
  if (hasEn) return "en_only";
  return "other";
}

async function fetchTtsChunk(lang: "km" | "en", text: string, ttsSpeed: string): Promise<Buffer> {
  const url =
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob` +
    `&tl=${encodeURIComponent(lang)}&ttsspeed=${encodeURIComponent(ttsSpeed)}` +
    `&q=${encodeURIComponent(text)}`;

  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Referer: "https://translate.google.com/",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`TTS provider returned HTTP ${res.status} for lang=${lang}.`);
  }

  const contentType = res.headers.get("content-type") ?? "";
  const buf = Buffer.from(await res.arrayBuffer());
  if (!contentType.includes("audio") || buf.byteLength < 100) {
    throw new Error(`TTS provider returned invalid audio payload (${contentType || "unknown"}).`);
  }

  return buf;
}

export async function POST(request: NextRequest) {
  const startedAt = performance.now();
  let langMode = "other";

  try {
    const body = (await request.json()) as TtsRequestBody;
    const rawSegments = Array.isArray(body?.segments) ? body.segments : [];

    if (rawSegments.length === 0 || rawSegments.length > 6) {
      return NextResponse.json(
        { ok: false, message: "Provide between 1 and 6 announcement segments." },
        { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
      );
    }

    const sanitizedSegments: TtsRequestSegment[] = [];
    let totalChars = 0;

    for (const seg of rawSegments) {
      const text = typeof seg?.text === "string" ? seg.text.trim() : "";
      const lang = seg?.lang === "km" || seg?.lang === "en" ? seg.lang : null;
      const id = typeof seg?.id === "string" && seg.id.trim() ? seg.id.trim() : lang ?? "seg";

      if (!lang) {
        return NextResponse.json(
          { ok: false, message: "Each segment must specify lang='km' or lang='en'." },
          { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
        );
      }

      if (!text) continue;
      totalChars += text.length;
      if (totalChars > 4000) {
        return NextResponse.json(
          { ok: false, message: "Announcement text exceeds the 4,000-character safety limit." },
          { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
        );
      }
      sanitizedSegments.push({ id, lang, text });
    }

    if (sanitizedSegments.length === 0) {
      return NextResponse.json(
        { ok: false, message: "Announcement text cannot be empty." },
        { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
      );
    }

    langMode = getLangModeTag(sanitizedSegments);
    const ttsSpeed = typeof body?.speed === "number" && body.speed <= 0.95 ? "0.88" : "1";

    const results: TtsResponseSegment[] = [];
    const allSegmentBuffers: Buffer[] = [];

    for (const seg of sanitizedSegments) {
      const chunks = splitTextIntoTtsChunks(seg.text, 170);
      const chunkBuffers = await Promise.all(
        chunks.map((chunk) => fetchTtsChunk(seg.lang, chunk, ttsSpeed))
      );
      const mergedBuffer = Buffer.concat(chunkBuffers);
      allSegmentBuffers.push(mergedBuffer);
      results.push({
        id: seg.id,
        lang: seg.lang,
        mimeType: "audio/mpeg",
        base64Mp3: mergedBuffer.toString("base64"),
        chunkCount: chunks.length,
      });
    }

    const combinedBase64Mp3 = Buffer.concat(allSegmentBuffers).toString("base64");

    metric("voice_announce.tts", 1, { outcome: "success", lang_mode: langMode });
    metric("voice_announce.tts.duration_ms", Math.round(performance.now() - startedAt), {
      outcome: "success",
      lang_mode: langMode,
    });

    return NextResponse.json(
      {
        ok: true,
        segments: results,
        combinedBase64Mp3,
      },
      { headers: NO_STORE_PRIVATE_HEADERS }
    );
  } catch (error) {
    metric("voice_announce.tts", 1, { outcome: "error", lang_mode: langMode });
    metric("voice_announce.tts.duration_ms", Math.round(performance.now() - startedAt), {
      outcome: "error",
      lang_mode: langMode,
    });

    return NextResponse.json(
      {
        ok: false,
        message: error instanceof Error ? error.message : "Failed to synthesize lobby announcement.",
      },
      { status: 500, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }
}
