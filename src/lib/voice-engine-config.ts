import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getAppState, isDatabaseConfigured, setAppState } from "@/lib/db";

export type CloudVoiceEngine =
  | "auto"
  | "gemini"
  | "azure"
  | "vercel_gateway"
  | "google_standard";

export type GeminiVoiceName = "Kore" | "Aoede" | "Leda" | "Zephyr" | "Charon" | "Puck";
export type AzureKhmerVoiceName = "km-KH-SreymomNeural" | "km-KH-PisethNeural";
export type AzureEnglishVoiceName =
  | "en-US-AvaMultilingualNeural"
  | "en-US-AndrewMultilingualNeural"
  | "en-GB-SoniaNeural";

export interface VoiceEngineSecretConfig {
  preferredEngine: CloudVoiceEngine;
  geminiApiKey?: string;
  geminiVoice: GeminiVoiceName;
  azureSpeechKey?: string;
  azureSpeechRegion: string;
  azureKhmerVoice: AzureKhmerVoiceName;
  azureEnglishVoice: AzureEnglishVoiceName;
  aiGatewayApiKey?: string;
  aiGatewayModel: string;
  updatedAt: string;
}

export interface PublicVoiceEngineStatus {
  preferredEngine: CloudVoiceEngine;
  hasGeminiKey: boolean;
  geminiKeyHint: string;
  geminiVoice: GeminiVoiceName;
  hasAzureKey: boolean;
  azureKeyHint: string;
  azureSpeechRegion: string;
  azureKhmerVoice: AzureKhmerVoiceName;
  azureEnglishVoice: AzureEnglishVoiceName;
  hasAiGatewayKey: boolean;
  aiGatewayKeyHint: string;
  aiGatewayModel: string;
  updatedAt: string;
}

export interface VoiceEngineConfigUpdateInput {
  preferredEngine?: CloudVoiceEngine;
  geminiApiKey?: string;
  clearGeminiKey?: boolean;
  geminiVoice?: GeminiVoiceName;
  azureSpeechKey?: string;
  clearAzureKey?: boolean;
  azureSpeechRegion?: string;
  azureKhmerVoice?: AzureKhmerVoiceName;
  azureEnglishVoice?: AzureEnglishVoiceName;
  aiGatewayApiKey?: string;
  clearAiGatewayKey?: boolean;
  aiGatewayModel?: string;
}

const APP_STATE_KEY = "voice_announce_engine_config_v1";
const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const LOCAL_CONFIG_PATH = path.join(BASE_RUNTIME_DIR, "data", "voice-engine-config.json");

const VALID_ENGINES = new Set<CloudVoiceEngine>([
  "auto",
  "gemini",
  "azure",
  "vercel_gateway",
  "google_standard",
]);
const VALID_GEMINI_VOICES = new Set<GeminiVoiceName>([
  "Kore",
  "Aoede",
  "Leda",
  "Zephyr",
  "Charon",
  "Puck",
]);
const VALID_AZURE_KM = new Set<AzureKhmerVoiceName>([
  "km-KH-SreymomNeural",
  "km-KH-PisethNeural",
]);
const VALID_AZURE_EN = new Set<AzureEnglishVoiceName>([
  "en-US-AvaMultilingualNeural",
  "en-US-AndrewMultilingualNeural",
  "en-GB-SoniaNeural",
]);

function defaultConfig(): VoiceEngineSecretConfig {
  return {
    preferredEngine: "auto",
    geminiVoice: "Kore",
    azureSpeechRegion: "southeastasia",
    azureKhmerVoice: "km-KH-SreymomNeural",
    azureEnglishVoice: "en-US-AvaMultilingualNeural",
    aiGatewayModel: "google/gemini-3.8-flash-tts",
    updatedAt: "",
  };
}

function maskKeyHint(key?: string): string {
  const trimmed = (key ?? "").trim();
  if (!trimmed) return "";
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

function sanitizeStoredConfig(raw: Partial<VoiceEngineSecretConfig> | null): VoiceEngineSecretConfig {
  const base = defaultConfig();
  if (!raw || typeof raw !== "object") return base;

  return {
    preferredEngine: VALID_ENGINES.has(raw.preferredEngine as CloudVoiceEngine)
      ? (raw.preferredEngine as CloudVoiceEngine)
      : base.preferredEngine,
    geminiApiKey: typeof raw.geminiApiKey === "string" ? raw.geminiApiKey.trim() || undefined : undefined,
    geminiVoice: VALID_GEMINI_VOICES.has(raw.geminiVoice as GeminiVoiceName)
      ? (raw.geminiVoice as GeminiVoiceName)
      : base.geminiVoice,
    azureSpeechKey:
      typeof raw.azureSpeechKey === "string" ? raw.azureSpeechKey.trim() || undefined : undefined,
    azureSpeechRegion:
      typeof raw.azureSpeechRegion === "string" && raw.azureSpeechRegion.trim()
        ? raw.azureSpeechRegion.trim().toLowerCase()
        : base.azureSpeechRegion,
    azureKhmerVoice: VALID_AZURE_KM.has(raw.azureKhmerVoice as AzureKhmerVoiceName)
      ? (raw.azureKhmerVoice as AzureKhmerVoiceName)
      : base.azureKhmerVoice,
    azureEnglishVoice: VALID_AZURE_EN.has(raw.azureEnglishVoice as AzureEnglishVoiceName)
      ? (raw.azureEnglishVoice as AzureEnglishVoiceName)
      : base.azureEnglishVoice,
    aiGatewayApiKey:
      typeof raw.aiGatewayApiKey === "string" ? raw.aiGatewayApiKey.trim() || undefined : undefined,
    aiGatewayModel:
      typeof raw.aiGatewayModel === "string" && raw.aiGatewayModel.trim()
        ? raw.aiGatewayModel.trim()
        : base.aiGatewayModel,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

async function readStoredRawConfig(): Promise<VoiceEngineSecretConfig> {
  if (isDatabaseConfigured()) {
    const stored = await getAppState<Partial<VoiceEngineSecretConfig>>(APP_STATE_KEY);
    return sanitizeStoredConfig(stored);
  }

  try {
    const rawText = await fs.readFile(LOCAL_CONFIG_PATH, "utf8");
    return sanitizeStoredConfig(JSON.parse(rawText) as Partial<VoiceEngineSecretConfig>);
  } catch {
    return defaultConfig();
  }
}

async function writeStoredRawConfig(config: VoiceEngineSecretConfig): Promise<void> {
  if (isDatabaseConfigured()) {
    await setAppState(APP_STATE_KEY, config);
    return;
  }

  await fs.mkdir(path.dirname(LOCAL_CONFIG_PATH), { recursive: true });
  await fs.writeFile(LOCAL_CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");
}

/**
 * Loads resolved voice engine config including server environment variable fallbacks.
 */
export async function getResolvedVoiceEngineConfig(): Promise<VoiceEngineSecretConfig> {
  const stored = await readStoredRawConfig();

  const envGemini =
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  const envAzureKey = process.env.AZURE_SPEECH_KEY?.trim();
  const envAzureRegion = process.env.AZURE_SPEECH_REGION?.trim()?.toLowerCase();
  const envGatewayKey = process.env.AI_GATEWAY_API_KEY?.trim();

  return {
    ...stored,
    geminiApiKey: stored.geminiApiKey || envGemini || undefined,
    azureSpeechKey: stored.azureSpeechKey || envAzureKey || undefined,
    azureSpeechRegion: stored.azureSpeechRegion || envAzureRegion || "southeastasia",
    aiGatewayApiKey: stored.aiGatewayApiKey || envGatewayKey || undefined,
  };
}

/**
 * Returns non-secret status and masked key hints safe to send to browser clients.
 */
export async function getPublicVoiceEngineStatus(): Promise<PublicVoiceEngineStatus> {
  const resolved = await getResolvedVoiceEngineConfig();
  return {
    preferredEngine: resolved.preferredEngine,
    hasGeminiKey: Boolean(resolved.geminiApiKey),
    geminiKeyHint: maskKeyHint(resolved.geminiApiKey),
    geminiVoice: resolved.geminiVoice,
    hasAzureKey: Boolean(resolved.azureSpeechKey),
    azureKeyHint: maskKeyHint(resolved.azureSpeechKey),
    azureSpeechRegion: resolved.azureSpeechRegion,
    azureKhmerVoice: resolved.azureKhmerVoice,
    azureEnglishVoice: resolved.azureEnglishVoice,
    hasAiGatewayKey: Boolean(resolved.aiGatewayApiKey),
    aiGatewayKeyHint: maskKeyHint(resolved.aiGatewayApiKey),
    aiGatewayModel: resolved.aiGatewayModel,
    updatedAt: resolved.updatedAt,
  };
}

/**
 * Updates team-wide voice engine settings while preserving existing stored secrets unless cleared.
 */
export async function saveVoiceEngineConfig(
  patch: VoiceEngineConfigUpdateInput
): Promise<PublicVoiceEngineStatus> {
  const current = await readStoredRawConfig();

  const next: VoiceEngineSecretConfig = sanitizeStoredConfig({
    ...current,
    preferredEngine: patch.preferredEngine ?? current.preferredEngine,
    geminiApiKey: patch.clearGeminiKey
      ? undefined
      : typeof patch.geminiApiKey === "string" && patch.geminiApiKey.trim()
        ? patch.geminiApiKey.trim()
        : current.geminiApiKey,
    geminiVoice: patch.geminiVoice ?? current.geminiVoice,
    azureSpeechKey: patch.clearAzureKey
      ? undefined
      : typeof patch.azureSpeechKey === "string" && patch.azureSpeechKey.trim()
        ? patch.azureSpeechKey.trim()
        : current.azureSpeechKey,
    azureSpeechRegion:
      typeof patch.azureSpeechRegion === "string" && patch.azureSpeechRegion.trim()
        ? patch.azureSpeechRegion.trim().toLowerCase()
        : current.azureSpeechRegion,
    azureKhmerVoice: patch.azureKhmerVoice ?? current.azureKhmerVoice,
    azureEnglishVoice: patch.azureEnglishVoice ?? current.azureEnglishVoice,
    aiGatewayApiKey: patch.clearAiGatewayKey
      ? undefined
      : typeof patch.aiGatewayApiKey === "string" && patch.aiGatewayApiKey.trim()
        ? patch.aiGatewayApiKey.trim()
        : current.aiGatewayApiKey,
    aiGatewayModel:
      typeof patch.aiGatewayModel === "string" && patch.aiGatewayModel.trim()
        ? patch.aiGatewayModel.trim()
        : current.aiGatewayModel,
    updatedAt: new Date().toISOString(),
  });

  await writeStoredRawConfig(next);
  return getPublicVoiceEngineStatus();
}
