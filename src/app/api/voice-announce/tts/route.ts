import { metric } from "@vercel/functions";
import { getVercelOidcToken } from "@vercel/oidc";
import { NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS } from "@/lib/device-session";
import { splitTextIntoTtsChunks } from "@/lib/voice-announce";
import {
  getResolvedVoiceEngineConfig,
  type AzureKhmerVoiceName,
  type CloudVoiceEngine,
  type GeminiVoiceName,
  type VoiceEngineSecretConfig,
} from "@/lib/voice-engine-config";

interface TtsRequestSegment {
  id: string;
  lang: "km" | "en";
  text: string;
}

interface TtsRequestBody {
  segments?: TtsRequestSegment[];
  speed?: number;
  engine?: CloudVoiceEngine;
  geminiVoice?: GeminiVoiceName;
  azureKhmerVoice?: AzureKhmerVoiceName;
}

type ResolvedEngineId =
  | "gemini_neural"
  | "azure_neural"
  | "vercel_gateway"
  | "google_standard";

interface TtsResponseSegment {
  id: string;
  lang: "km" | "en";
  mimeType: "audio/wav" | "audio/mpeg";
  base64Audio: string;
  chunksBase64: string[];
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

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Wraps raw 16-bit signed little-endian PCM bytes into a standard RIFF/WAVE container.
 */
function pcm16ToWavBuffer(pcmBuffer: Buffer, sampleRate = 24000, numChannels = 1): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * numChannels * 2;
  const blockAlign = numChannels * 2;
  const dataLength = pcmBuffer.byteLength;

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // Linear PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataLength, 40);

  return Buffer.concat([header, pcmBuffer]);
}

async function synthesizeWithGeminiNeural(
  text: string,
  voiceName: GeminiVoiceName,
  apiKey: string
): Promise<{ rawPcm24k: Buffer; wavBuffer: Buffer }> {
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent";

  const promptText =
    "Speak in a warm, clear, confident, welcoming luxury passenger terminal PA announcer voice with natural broadcast presence and steady pacing:\n\n" +
    text;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Gemini Neural TTS failed (HTTP ${res.status}): ${errText.slice(0, 220) || res.statusText}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { data?: string; mimeType?: string };
        }>;
      };
    }>;
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => typeof p.inlineData?.data === "string");
  const base64Pcm = audioPart?.inlineData?.data;
  if (!base64Pcm) {
    throw new Error("Gemini Neural TTS returned no inline audio data.");
  }

  const rawPcm24k = Buffer.from(base64Pcm, "base64");
  return {
    rawPcm24k,
    wavBuffer: pcm16ToWavBuffer(rawPcm24k, 24000, 1),
  };
}

async function synthesizeWithAzureNeural(
  text: string,
  lang: "km" | "en",
  voiceName: string,
  region: string,
  subscriptionKey: string,
  speed: number
): Promise<Buffer> {
  const endpoint = `https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`;
  const xmlLang = lang === "km" ? "km-KH" : voiceName.startsWith("en-GB") ? "en-GB" : "en-US";
  const rate = speed <= 0.92 ? "-6%" : "0%";

  const ssml = `<speak version="1.0" xml:lang="${xmlLang}"><voice name="${escapeXml(
    voiceName
  )}"><prosody rate="${rate}" volume="+20%">${escapeXml(text)}</prosody></voice></speak>`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": subscriptionKey,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
      "User-Agent": "KS-AI-Lobby-PA",
    },
    body: ssml,
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Azure Neural Speech failed (HTTP ${res.status}): ${errText.slice(0, 220) || res.statusText}`
    );
  }

  return Buffer.from(await res.arrayBuffer());
}

async function synthesizeWithVercelGateway(
  text: string,
  lang: "km" | "en",
  config: VoiceEngineSecretConfig,
  voiceOverride?: GeminiVoiceName
): Promise<{ audioBuffer: Buffer; mimeType: "audio/wav" | "audio/mpeg" }> {
  const token = config.aiGatewayApiKey || (await getVercelOidcToken().catch(() => ""));
  if (!token) {
    throw new Error(
      "Vercel AI Gateway requires AI_GATEWAY_API_KEY or Vercel OIDC authentication."
    );
  }

  const model = config.aiGatewayModel || "google/gemini-3.8-flash-tts";
  const isGoogleModel = model.startsWith("google/");
  const outputFormat = isGoogleModel ? "wav" : "mp3";

  const bodyPayload: Record<string, unknown> = {
    text,
    outputFormat,
    language: lang,
  };

  if (isGoogleModel) {
    bodyPayload.voice = voiceOverride || config.geminiVoice || "Kore";
    bodyPayload.instructions =
      "Speak in a warm, clear, confident airport boarding announcer voice with broadcast presence.";
  } else if (model.startsWith("openai/")) {
    bodyPayload.voice = "nova";
  }

  const res = await fetch("https://ai-gateway.vercel.sh/v4/ai/speech-model", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "ai-gateway-protocol-version": "0.0.1",
      "ai-speech-model-specification-version": "4",
      "ai-model-id": model,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(bodyPayload),
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Vercel AI Gateway TTS failed (HTTP ${res.status}): ${errText.slice(0, 260) || res.statusText}`
    );
  }

  const json = (await res.json()) as { audio?: string };
  if (!json.audio) {
    throw new Error("Vercel AI Gateway TTS returned no audio payload.");
  }

  return {
    audioBuffer: Buffer.from(json.audio, "base64"),
    mimeType: outputFormat === "wav" ? "audio/wav" : "audio/mpeg",
  };
}

async function fetchGoogleStandardChunk(
  lang: "km" | "en",
  text: string,
  ttsSpeed: string
): Promise<Buffer> {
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
    throw new Error(`Standard TTS returned HTTP ${res.status} for lang=${lang}.`);
  }

  const contentType = res.headers.get("content-type") ?? "";
  const buf = Buffer.from(await res.arrayBuffer());
  if (!contentType.includes("audio") || buf.byteLength < 100) {
    throw new Error(`Standard TTS returned invalid audio (${contentType || "unknown"}).`);
  }

  return buf;
}

async function synthesizeWithGoogleStandard(
  segments: TtsRequestSegment[],
  speed: number
): Promise<{
  engineUsed: ResolvedEngineId;
  voiceLabel: string;
  mimeType: "audio/mpeg";
  downloadExt: "mp3";
  results: TtsResponseSegment[];
  combinedBase64Audio: string;
}> {
  // Keep natural 1.0 rate by default; only apply slight 0.95 when slow speed explicitly requested
  const ttsSpeed = speed <= 0.92 ? "0.95" : "1";
  const results: TtsResponseSegment[] = [];
  const allBuffers: Buffer[] = [];

  for (const seg of segments) {
    const chunks = splitTextIntoTtsChunks(seg.text, 170);
    const chunkBuffers = await Promise.all(
      chunks.map((chunk) => fetchGoogleStandardChunk(seg.lang, chunk, ttsSpeed))
    );
    const merged = Buffer.concat(chunkBuffers);
    allBuffers.push(merged);
    results.push({
      id: seg.id,
      lang: seg.lang,
      mimeType: "audio/mpeg",
      base64Audio: merged.toString("base64"),
      chunksBase64: chunkBuffers.map((b) => b.toString("base64")),
      chunkCount: chunks.length,
    });
  }

  return {
    engineUsed: "google_standard",
    voiceLabel: "Standard Cloud (PA-Boosted)",
    mimeType: "audio/mpeg",
    downloadExt: "mp3",
    results,
    combinedBase64Audio: Buffer.concat(allBuffers).toString("base64"),
  };
}

export async function POST(request: NextRequest) {
  const startedAt = performance.now();
  let langMode = "other";
  let engineTag = "unknown";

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
      const id = typeof seg?.id === "string" && seg.id.trim() ? seg.id.trim() : (lang ?? "seg");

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
    const speed = typeof body?.speed === "number" ? body.speed : 1;
    const config = await getResolvedVoiceEngineConfig();
    const requestedEngine = body?.engine ?? config.preferredEngine ?? "auto";
    const geminiVoice = body?.geminiVoice ?? config.geminiVoice;
    const azureKmVoice = body?.azureKhmerVoice ?? config.azureKhmerVoice;

    const tryGemini = async () => {
      if (!config.geminiApiKey) {
        throw new Error("Gemini API key is not configured.");
      }
      const synthesized = await Promise.all(
        sanitizedSegments.map(async (seg) => {
          const audio = await synthesizeWithGeminiNeural(
            seg.text,
            geminiVoice,
            config.geminiApiKey!
          );
          return { seg, ...audio };
        })
      );

      const results: TtsResponseSegment[] = synthesized.map((item) => {
        const b64 = item.wavBuffer.toString("base64");
        return {
          id: item.seg.id,
          lang: item.seg.lang,
          mimeType: "audio/wav",
          base64Audio: b64,
          chunksBase64: [b64],
          chunkCount: 1,
        };
      });

      const pcmParts: Buffer[] = [];
      synthesized.forEach((item, index) => {
        if (index > 0) {
          // 1.0s silence at 24kHz 16-bit mono
          pcmParts.push(Buffer.alloc(24000 * 2));
        }
        pcmParts.push(item.rawPcm24k);
      });
      const combinedWav = pcm16ToWavBuffer(Buffer.concat(pcmParts), 24000, 1);

      return {
        engineUsed: "gemini_neural" as ResolvedEngineId,
        voiceLabel: `Gemini Neural (${geminiVoice})`,
        mimeType: "audio/wav" as const,
        downloadExt: "wav" as const,
        results,
        combinedBase64Audio: combinedWav.toString("base64"),
      };
    };

    const tryAzure = async () => {
      if (!config.azureSpeechKey) {
        throw new Error("Azure Speech key is not configured.");
      }
      const synthesized = await Promise.all(
        sanitizedSegments.map(async (seg) => {
          const voiceName = seg.lang === "km" ? azureKmVoice : config.azureEnglishVoice;
          const buf = await synthesizeWithAzureNeural(
            seg.text,
            seg.lang,
            voiceName,
            config.azureSpeechRegion || "southeastasia",
            config.azureSpeechKey!,
            speed
          );
          return { seg, buf };
        })
      );

      const results: TtsResponseSegment[] = synthesized.map((item) => {
        const b64 = item.buf.toString("base64");
        return {
          id: item.seg.id,
          lang: item.seg.lang,
          mimeType: "audio/mpeg",
          base64Audio: b64,
          chunksBase64: [b64],
          chunkCount: 1,
        };
      });

      return {
        engineUsed: "azure_neural" as ResolvedEngineId,
        voiceLabel: `Azure Neural (${azureKmVoice === "km-KH-PisethNeural" ? "Piseth" : "Sreymom"})`,
        mimeType: "audio/mpeg" as const,
        downloadExt: "mp3" as const,
        results,
        combinedBase64Audio: Buffer.concat(synthesized.map((s) => s.buf)).toString("base64"),
      };
    };

    const tryGateway = async () => {
      const synthesized = await Promise.all(
        sanitizedSegments.map(async (seg) => {
          const audio = await synthesizeWithVercelGateway(
            seg.text,
            seg.lang,
            config,
            geminiVoice
          );
          return { seg, ...audio };
        })
      );

      const firstMime = synthesized[0]?.mimeType ?? "audio/mpeg";
      const results: TtsResponseSegment[] = synthesized.map((item) => {
        const b64 = item.audioBuffer.toString("base64");
        return {
          id: item.seg.id,
          lang: item.seg.lang,
          mimeType: item.mimeType,
          base64Audio: b64,
          chunksBase64: [b64],
          chunkCount: 1,
        };
      });

      return {
        engineUsed: "vercel_gateway" as ResolvedEngineId,
        voiceLabel: `AI Gateway (${config.aiGatewayModel})`,
        mimeType: firstMime,
        downloadExt: (firstMime === "audio/wav" ? "wav" : "mp3") as "wav" | "mp3",
        results,
        combinedBase64Audio: Buffer.concat(synthesized.map((s) => s.audioBuffer)).toString("base64"),
      };
    };

    let output:
      | {
          engineUsed: ResolvedEngineId;
          voiceLabel: string;
          mimeType: "audio/wav" | "audio/mpeg";
          downloadExt: "wav" | "mp3";
          results: TtsResponseSegment[];
          combinedBase64Audio: string;
        }
      | undefined;

    if (requestedEngine === "gemini") {
      output = await tryGemini();
    } else if (requestedEngine === "azure") {
      output = await tryAzure();
    } else if (requestedEngine === "vercel_gateway") {
      output = await tryGateway();
    } else if (requestedEngine === "google_standard") {
      output = await synthesizeWithGoogleStandard(sanitizedSegments, speed);
    } else {
      // "auto": try configured neural engines first, fall back cleanly to PA-boosted standard
      const attempts: Array<() => Promise<NonNullable<typeof output>>> = [];
      if (config.geminiApiKey) attempts.push(tryGemini);
      if (config.azureSpeechKey) attempts.push(tryAzure);
      if (config.aiGatewayApiKey) attempts.push(tryGateway);
      attempts.push(() => synthesizeWithGoogleStandard(sanitizedSegments, speed));

      let lastErr: unknown = null;
      for (const attempt of attempts) {
        try {
          output = await attempt();
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!output) {
        throw lastErr ?? new Error("All TTS engines failed.");
      }
    }

    engineTag = output.engineUsed;

    metric("voice_announce.tts", 1, {
      outcome: "success",
      lang_mode: langMode,
      engine: engineTag,
    });
    metric("voice_announce.tts.duration_ms", Math.round(performance.now() - startedAt), {
      outcome: "success",
      lang_mode: langMode,
      engine: engineTag,
    });

    return NextResponse.json(
      {
        ok: true,
        engineUsed: output.engineUsed,
        voiceLabel: output.voiceLabel,
        mimeType: output.mimeType,
        downloadExt: output.downloadExt,
        segments: output.results,
        combinedBase64Audio: output.combinedBase64Audio,
      },
      { headers: NO_STORE_PRIVATE_HEADERS }
    );
  } catch (error) {
    metric("voice_announce.tts", 1, {
      outcome: "error",
      lang_mode: langMode,
      engine: engineTag,
    });
    metric("voice_announce.tts.duration_ms", Math.round(performance.now() - startedAt), {
      outcome: "error",
      lang_mode: langMode,
      engine: engineTag,
    });

    return NextResponse.json(
      {
        ok: false,
        message:
          error instanceof Error ? error.message : "Failed to synthesize lobby announcement.",
      },
      { status: 500, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }
}
