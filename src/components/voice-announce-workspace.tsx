"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  VOICE_LOCATIONS,
  buildBoardingAnnouncement,
  resolveVoiceLocation,
  type AnnouncementLanguageMode,
  type AnnouncementPreset,
} from "@/lib/voice-announce";
import type {
  AzureEnglishVoiceName,
  AzureKhmerVoiceName,
  CloudVoiceEngine,
  GeminiVoiceName,
  PublicVoiceEngineStatus,
} from "@/lib/voice-engine-config";
import type { BoardingGridResponse, BoardingTripOption } from "@/types/boarding";
import type { BookMeBusAuthStatus } from "@/types/bookmebus";

interface VoiceAnnounceWorkspaceProps {
  bmbAuthStatus: BookMeBusAuthStatus;
  initialTodayDates: { bookmebusDate: string; isoDate: string };
  initialOriginName?: string;
  initialDestinationName?: string;
  initialDepartureTime?: string;
  initialPlateNumber?: string;
  embedded?: boolean;
  onCloseEmbedded?: () => void;
}

type VoiceSourceMode = "auto" | "cloud_neural" | "browser_natural" | "cloud_standard";
type PaBoostLevel = 1 | 1.65 | 2.2;

type PlaybackStage =
  | "idle"
  | "loading"
  | "chime"
  | "chime_pause"
  | "speaking_km"
  | "inter_pause"
  | "speaking_en"
  | "repeat_pause";

interface TtsSynthesizedSegment {
  id: string;
  lang: "km" | "en";
  mimeType: "audio/wav" | "audio/mpeg";
  base64Audio: string;
  chunksBase64: string[];
  chunkCount: number;
}

interface TtsCacheEntry {
  engineUsed: string;
  voiceLabel: string;
  mimeType: "audio/wav" | "audio/mpeg";
  downloadExt: "wav" | "mp3";
  segments: TtsSynthesizedSegment[];
  combinedBase64Audio: string;
}

interface StoredVoicePrefs {
  preset: AnnouncementPreset;
  langMode: AnnouncementLanguageMode;
  voiceSource: VoiceSourceMode;
  speed: 0.94 | 1;
  repeatCount: 1 | 2;
  chimeEnabled: boolean;
  paBoost: PaBoostLevel;
  volume: number;
}

interface BrowserVoicesSummary {
  kmVoice: SpeechSynthesisVoice | null;
  enVoice: SpeechSynthesisVoice | null;
  kmVoices: SpeechSynthesisVoice[];
}

interface MasterTimeline {
  chimeEnd: number;
  kmStart: number;
  kmEnd: number;
  enStart: number;
  enEnd: number;
  totalDuration: number;
}

interface RenderedMasterEntry {
  wavBlob: Blob;
  buffer: AudioBuffer;
  timeline: MasterTimeline;
}

const PREFS_STORAGE_KEY = "ks_voice_announce_prefs_v1";
const PLATES_STORAGE_KEY = "ks_voice_recent_plates_v1";
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
const DEFAULT_PLATES = ["2AK 57-01"];
const QUICK_TIME_CHIPS = [
  "07:00 AM",
  "08:00 AM",
  "09:00 AM",
  "10:30 AM",
  "01:30 PM",
  "03:30 PM",
  "05:00 PM",
];

const GEMINI_VOICE_OPTIONS: Array<{ id: GeminiVoiceName; label: string }> = [
  { id: "Kore", label: "Kore — Warm Female PA (Recommended)" },
  { id: "Aoede", label: "Aoede — Bright Female" },
  { id: "Leda", label: "Leda — VIP Concierge Female" },
  { id: "Zephyr", label: "Zephyr — Crisp Female" },
  { id: "Charon", label: "Charon — Deep Male PA" },
  { id: "Puck", label: "Puck — Clear Male" },
];

function toBookMeBusDate(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const sampleRate = buffer.sampleRate;
  const channelData = buffer.getChannelData(0);
  const numSamples = channelData.length;
  const dataBytes = numSamples * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(arrayBuffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    let s = channelData[i];
    if (s > 0.92 || s < -0.92) {
      s = Math.tanh(s);
    }
    const clamped = Math.max(-1, Math.min(1, s));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

function formatStageLabel(stage: PlaybackStage): string {
  switch (stage) {
    case "loading":
      return "Preparing Voice...";
    case "chime":
      return "🔔 Playing Chime (1.5s)...";
    case "chime_pause":
      return "⏸ 0.5s Pause...";
    case "speaking_km":
      return "🇰🇭 Speaking Khmer...";
    case "inter_pause":
      return "⏸ 1.0s Pause...";
    case "speaking_en":
      return "🇬🇧 Speaking English...";
    case "repeat_pause":
      return "⏸ Preparing Repeat...";
    default:
      return "Ready";
  }
}

function pickBestBrowserVoices(voices: SpeechSynthesisVoice[]): BrowserVoicesSummary {
  const kmVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("km"));
  const kmVoice =
    kmVoices.find((v) => /sreymom/i.test(v.name) && /natural|online/i.test(v.name)) ??
    kmVoices.find((v) => /natural|online/i.test(v.name)) ??
    kmVoices[0] ??
    null;

  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const enVoice =
    enVoices.find((v) => /avamultilingual|sonia|jenny|aria/i.test(v.name) && /natural|online/i.test(v.name)) ??
    enVoices.find((v) => /natural|online/i.test(v.name)) ??
    enVoices.find((v) => /google uk english female|google us english/i.test(v.name)) ??
    enVoices[0] ??
    null;

  return { kmVoice, enVoice, kmVoices };
}

export function VoiceAnnounceWorkspace({
  bmbAuthStatus,
  initialTodayDates,
  initialOriginName = "Phnom Penh",
  initialDestinationName = "Kampot",
  initialDepartureTime = "09:00 AM",
  initialPlateNumber = "2AK 57-01",
  embedded = false,
  onCloseEmbedded,
}: VoiceAnnounceWorkspaceProps) {
  const initialOrigin = useMemo(() => resolveVoiceLocation(initialOriginName), [initialOriginName]);
  const initialDest = useMemo(
    () => resolveVoiceLocation(initialDestinationName),
    [initialDestinationName]
  );

  // Builder state
  const [preset, setPreset] = useState<AnnouncementPreset>("pre_boarding");
  const [originKey, setOriginKey] = useState(initialOrigin.key);
  const [destinationKey, setDestinationKey] = useState(initialDest.key);
  const [departureTime, setDepartureTime] = useState(initialDepartureTime || "09:00 AM");
  const [plateNumber, setPlateNumber] = useState(initialPlateNumber);
  const [minutesToDeparture, setMinutesToDeparture] = useState<number>(10);
  const [recentPlates, setRecentPlates] = useState<string[]>(DEFAULT_PLATES);

  // Audio & Mastering settings
  const [langMode, setLangMode] = useState<AnnouncementLanguageMode>("km_en");
  const [voiceSource, setVoiceSource] = useState<VoiceSourceMode>("auto");
  const [speed, setSpeed] = useState<0.94 | 1>(1);
  const [repeatCount, setRepeatCount] = useState<1 | 2>(1);
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [paBoost, setPaBoost] = useState<PaBoostLevel>(1.65);
  const [volume, setVolume] = useState(1);

  // Cloud Neural engine status & setup modal state
  const [engineStatus, setEngineStatus] = useState<PublicVoiceEngineStatus | null>(null);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [savingSetup, setSavingSetup] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupSavedNotice, setSetupSavedNotice] = useState<string | null>(null);

  // Setup modal form fields
  const [formPreferredEngine, setFormPreferredEngine] = useState<CloudVoiceEngine>("auto");
  const [formGeminiKey, setFormGeminiKey] = useState("");
  const [formGeminiVoice, setFormGeminiVoice] = useState<GeminiVoiceName>("Kore");
  const [formAzureKey, setFormAzureKey] = useState("");
  const [formAzureRegion, setFormAzureRegion] = useState("southeastasia");
  const [formAzureKmVoice, setFormAzureKmVoice] =
    useState<AzureKhmerVoiceName>("km-KH-SreymomNeural");
  const [formAzureEnVoice, setFormAzureEnVoice] =
    useState<AzureEnglishVoiceName>("en-US-AvaMultilingualNeural");
  const [formGatewayKey, setFormGatewayKey] = useState("");
  const [formGatewayModel, setFormGatewayModel] = useState("google/gemini-3.8-flash-tts");

  // Browser Natural Neural voice detection (Microsoft Edge Sreymom / Piseth)
  const [browserVoices, setBrowserVoices] = useState<BrowserVoicesSummary>({
    kmVoice: null,
    enVoice: null,
    kmVoices: [],
  });
  const [selectedBrowserKmVoiceName, setSelectedBrowserKmVoiceName] = useState("");

  // Manual script overrides (null = auto-generated from builder fields)
  const [khmerOverride, setKhmerOverride] = useState<string | null>(null);
  const [englishOverride, setEnglishOverride] = useState<string | null>(null);

  // Playback state
  const [stage, setStage] = useState<PlaybackStage>("idle");
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string>("");
  const [masteredAudioUrl, setMasteredAudioUrl] = useState<string | null>(null);
  const [isAutomatedPreviewTab, setIsAutomatedPreviewTab] = useState(false);
  const [copiedLocalUrl, setCopiedLocalUrl] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  // BookMeBus quick-fill trips
  const [tripIsoDate, setTripIsoDate] = useState(initialTodayDates.isoDate);
  const [trips, setTrips] = useState<BoardingTripOption[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const [isLoadingTrips, setIsLoadingTrips] = useState(false);
  const [tripsInfo, setTripsInfo] = useState<string | null>(null);

  // Refs for cancellation, audio mastering & caching
  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const activeAudioCtxRef = useRef<AudioContext | null>(null);
  const playerAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const masteredUrlRef = useRef<string | null>(null);
  const activeTimerRef = useRef<number | null>(null);
  const activeTimelineTimerRef = useRef<number | null>(null);
  const cacheRef = useRef<Map<string, TtsCacheEntry>>(new Map());
  const renderedCacheRef = useRef<Map<string, RenderedMasterEntry>>(new Map());
  const prefsHydratedRef = useRef(false);

  const canUseBookMeBus =
    bmbAuthStatus.hasSavedSession ||
    bmbAuthStatus.hasSavedCredentials ||
    bmbAuthStatus.hasEnvCredentials;

  const hasAnyCloudNeural = Boolean(
    engineStatus?.hasGeminiKey || engineStatus?.hasAzureKey || engineStatus?.hasAiGatewayKey
  );

  const originLoc = useMemo(
    () => VOICE_LOCATIONS.find((l) => l.key === originKey) ?? VOICE_LOCATIONS[0],
    [originKey]
  );
  const destLoc = useMemo(
    () => VOICE_LOCATIONS.find((l) => l.key === destinationKey) ?? VOICE_LOCATIONS[1],
    [destinationKey]
  );

  // Hydrate saved preferences & recent plate chips from localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const rawPrefs = window.localStorage.getItem(PREFS_STORAGE_KEY);
        if (rawPrefs) {
          const parsed = JSON.parse(rawPrefs) as Partial<StoredVoicePrefs>;
          if (
            parsed.preset === "pre_boarding" ||
            parsed.preset === "now_boarding" ||
            parsed.preset === "final_call"
          ) {
            setPreset(parsed.preset);
          }
          if (
            parsed.langMode === "km_en" ||
            parsed.langMode === "km_only" ||
            parsed.langMode === "en_only"
          ) {
            setLangMode(parsed.langMode);
          }
          if (
            parsed.voiceSource === "auto" ||
            parsed.voiceSource === "cloud_neural" ||
            parsed.voiceSource === "browser_natural" ||
            parsed.voiceSource === "cloud_standard"
          ) {
            setVoiceSource(parsed.voiceSource);
          }
          if (parsed.speed === 0.94 || parsed.speed === 1) {
            setSpeed(parsed.speed);
          }
          if (parsed.repeatCount === 1 || parsed.repeatCount === 2) {
            setRepeatCount(parsed.repeatCount);
          }
          if (typeof parsed.chimeEnabled === "boolean") {
            setChimeEnabled(parsed.chimeEnabled);
          }
          if (parsed.paBoost === 1 || parsed.paBoost === 1.65 || parsed.paBoost === 2.2) {
            setPaBoost(parsed.paBoost);
          }
          if (typeof parsed.volume === "number" && parsed.volume >= 0.5 && parsed.volume <= 1) {
            setVolume(parsed.volume);
          }
        }

        const rawPlates = window.localStorage.getItem(PLATES_STORAGE_KEY);
        if (rawPlates) {
          const parsedPlates = JSON.parse(rawPlates);
          if (Array.isArray(parsedPlates)) {
            const cleaned = parsedPlates
              .map((p) => String(p).trim().toUpperCase())
              .filter(Boolean)
              .slice(0, 12);
            if (cleaned.length > 0) {
              setRecentPlates(cleaned);
            }
          }
        }
      } catch {
        // ignore storage errors
      } finally {
        prefsHydratedRef.current = true;
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  // Persist preferences when changed
  useEffect(() => {
    if (!prefsHydratedRef.current) return;
    try {
      const payload: StoredVoicePrefs = {
        preset,
        langMode,
        voiceSource,
        speed,
        repeatCount,
        chimeEnabled,
        paBoost,
        volume,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [preset, langMode, voiceSource, speed, repeatCount, chimeEnabled, paBoost, volume]);

  // Fetch team-wide Neural Voice engine status from /api/voice-announce/config
  const loadEngineConfig = useCallback(async () => {
    try {
      const res = await fetch("/api/voice-announce/config");
      const data = (await res.json()) as { ok?: boolean; status?: PublicVoiceEngineStatus };
      if (res.ok && data.ok && data.status) {
        setEngineStatus(data.status);
        setFormPreferredEngine(data.status.preferredEngine);
        setFormGeminiVoice(data.status.geminiVoice);
        setFormAzureRegion(data.status.azureSpeechRegion);
        setFormAzureKmVoice(data.status.azureKhmerVoice);
        setFormAzureEnVoice(data.status.azureEnglishVoice);
        setFormGatewayModel(data.status.aiGatewayModel);
      }
    } catch {
      // keep fallback state
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEngineConfig();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadEngineConfig]);

  // Detect Microsoft Edge / OS Natural Neural voices (e.g. Microsoft Sreymom Online (Natural))
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    const refreshVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const summary = pickBestBrowserVoices(all);
      setBrowserVoices(summary);
      if (summary.kmVoice) {
        setSelectedBrowserKmVoiceName((prev) => prev || summary.kmVoice!.name);
      }
    };

    const timer = window.setTimeout(refreshVoices, 0);
    window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);

    return () => {
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener("voiceschanged", refreshVoices);
    };
  }, []);

  // Detect automated side-panel preview tabs (host mutes speaker output)
  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.webdriver) {
      const timer = window.setTimeout(() => setIsAutomatedPreviewTab(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  const savePlateChip = useCallback((rawPlate: string) => {
    const normalized = rawPlate.trim().toUpperCase();
    if (!normalized) return;
    setRecentPlates((prev) => {
      const next = [normalized, ...prev.filter((p) => p !== normalized)].slice(0, 12);
      try {
        window.localStorage.setItem(PLATES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const removePlateChip = useCallback((plateToRemove: string) => {
    setRecentPlates((prev) => {
      const next = prev.filter((p) => p !== plateToRemove);
      try {
        window.localStorage.setItem(PLATES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const generated = useMemo(
    () =>
      buildBoardingAnnouncement({
        preset,
        originEn: originLoc.englishName,
        originKh: originLoc.khmerName,
        destinationEn: destLoc.englishName,
        destinationKh: destLoc.khmerName,
        departureTime,
        plateNumber,
        minutesToDeparture,
      }),
    [preset, originLoc, destLoc, departureTime, plateNumber, minutesToDeparture]
  );

  const khmerText = khmerOverride ?? generated.khmerDisplay;
  const englishText = englishOverride ?? generated.englishDisplay;

  // Use phonetic speech version when unedited; use exact staff edit when customized
  const khmerTtsText = khmerOverride !== null ? khmerOverride.trim() : generated.khmerSpeech;
  const englishTtsText = englishOverride !== null ? englishOverride.trim() : generated.englishSpeech;

  const stopPlayback = useCallback(() => {
    runIdRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (activeTimerRef.current !== null) {
      window.clearTimeout(activeTimerRef.current);
      activeTimerRef.current = null;
    }
    if (activeTimelineTimerRef.current !== null) {
      window.clearInterval(activeTimelineTimerRef.current);
      activeTimelineTimerRef.current = null;
    }
    if (playerAudioRef.current) {
      try {
        playerAudioRef.current.ontimeupdate = null;
        playerAudioRef.current.onended = null;
        playerAudioRef.current.onerror = null;
        playerAudioRef.current.pause();
        playerAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      activeSourceRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setStage("idle");
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
      if (masteredUrlRef.current) {
        URL.revokeObjectURL(masteredUrlRef.current);
        masteredUrlRef.current = null;
      }
      if (activeAudioCtxRef.current) {
        try {
          void activeAudioCtxRef.current.close();
        } catch {
          // ignore
        }
        activeAudioCtxRef.current = null;
      }
    };
  }, [stopPlayback]);

  /**
   * Unlocks Web Audio & HTMLAudioElement synchronously inside the click handler
   * BEFORE any async network fetch so transient browser user-activation is never lost.
   */
  const unlockAudioOnUserGesture = useCallback(() => {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      if (!activeAudioCtxRef.current || activeAudioCtxRef.current.state === "closed") {
        activeAudioCtxRef.current = new AudioCtx();
      }
      if (activeAudioCtxRef.current.state === "suspended") {
        void activeAudioCtxRef.current.resume().catch(() => undefined);
      }
    }

    if (!playerAudioRef.current) {
      playerAudioRef.current = new Audio();
    }
    if (!audioUnlockedRef.current && playerAudioRef.current) {
      audioUnlockedRef.current = true;
      try {
        playerAudioRef.current.src = SILENT_WAV_DATA_URI;
        playerAudioRef.current.volume = 0.01;
        void playerAudioRef.current.play().catch(() => undefined);
      } catch {
        // ignore
      }
    }
  }, []);

  const getOrCreateAudioContext = useCallback(async (): Promise<AudioContext> => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error("Web Audio API is not supported in this browser.");
    }
    if (!activeAudioCtxRef.current || activeAudioCtxRef.current.state === "closed") {
      activeAudioCtxRef.current = new AudioCtx();
    }
    if (activeAudioCtxRef.current.state === "suspended") {
      await activeAudioCtxRef.current.resume().catch(() => undefined);
    }
    return activeAudioCtxRef.current;
  }, []);

  const waitMs = useCallback((ms: number, runId: number): Promise<boolean> => {
    return new Promise((resolve) => {
      if (runIdRef.current !== runId) {
        resolve(false);
        return;
      }
      activeTimerRef.current = window.setTimeout(() => {
        activeTimerRef.current = null;
        resolve(runIdRef.current === runId);
      }, ms);
    });
  }, []);

  const playAirportChime = useCallback(
    async (runId: number): Promise<boolean> => {
      if (runIdRef.current !== runId) return false;
      const ctx = await getOrCreateAudioContext();

      // Soft 3-note ascending airport terminal bell (G4 -> B4 -> D5)
      const notes = [
        { freq: 392.0, offset: 0.0, duration: 0.58 },
        { freq: 493.88, offset: 0.42, duration: 0.62 },
        { freq: 587.33, offset: 0.84, duration: 0.72 },
      ];
      const now = ctx.currentTime;
      const masterGain = 0.2 * volume;

      for (const note of notes) {
        const start = now + note.offset;
        const end = start + note.duration;

        const oscFundamental = ctx.createOscillator();
        const oscHarmonic = ctx.createOscillator();
        const gain = ctx.createGain();
        const harmonicGain = ctx.createGain();

        oscFundamental.type = "sine";
        oscFundamental.frequency.setValueAtTime(note.freq, start);

        oscHarmonic.type = "triangle";
        oscHarmonic.frequency.setValueAtTime(note.freq * 2, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(masterGain, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);

        harmonicGain.gain.setValueAtTime(0.0001, start);
        harmonicGain.gain.linearRampToValueAtTime(masterGain * 0.16, start + 0.02);
        harmonicGain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration * 0.65);

        oscFundamental.connect(gain);
        oscHarmonic.connect(harmonicGain);
        harmonicGain.connect(gain);
        gain.connect(ctx.destination);

        oscFundamental.start(start);
        oscHarmonic.start(start);
        oscFundamental.stop(end + 0.02);
        oscHarmonic.stop(end + 0.02);
      }

      return waitMs(1550, runId);
    },
    [getOrCreateAudioContext, volume, waitMs]
  );

  /**
   * Renders the full pass (optional chime + normalized PA-mastered Khmer + 1s pause + English)
   * offline into a single crisp 24kHz 16-bit WAV Blob.
   */
  const renderMasteredAnnouncementWav = useCallback(
    async (
      tts: TtsCacheEntry,
      includeChime: boolean
    ): Promise<RenderedMasterEntry> => {
      const renderKey = `${tts.engineUsed}|${tts.combinedBase64Audio.slice(0, 64)}|${tts.combinedBase64Audio.length}|${includeChime}|${paBoost}|${speed}`;
      const existing = renderedCacheRef.current.get(renderKey);
      if (existing) return existing;

      const decodeCtx = new OfflineAudioContext(1, 1, 24000);
      const decodeSegment = async (seg?: TtsSynthesizedSegment): Promise<AudioBuffer[]> => {
        if (!seg) return [];
        const chunks = seg.chunksBase64?.length ? seg.chunksBase64 : [seg.base64Audio];
        const buffers: AudioBuffer[] = [];
        for (const b64 of chunks) {
          const rawBytes = base64ToUint8Array(b64);
          const arrayBuf = rawBytes.buffer.slice(
            rawBytes.byteOffset,
            rawBytes.byteOffset + rawBytes.byteLength
          );
          const decoded = await decodeCtx.decodeAudioData(arrayBuf);
          buffers.push(decoded);
        }
        return buffers;
      };

      const kmSeg = tts.segments.find((s) => s.lang === "km");
      const enSeg = tts.segments.find((s) => s.lang === "en");
      const [kmBuffers, enBuffers] = await Promise.all([
        decodeSegment(kmSeg),
        decodeSegment(enSeg),
      ]);

      let cursor = includeChime ? 2.05 : 0; // 1.55s chime + 0.5s pause
      const chimeEnd = includeChime ? 1.55 : 0;

      const scheduledItems: Array<{ buffer: AudioBuffer; startSec: number }> = [];
      const kmStart = cursor;
      for (let i = 0; i < kmBuffers.length; i += 1) {
        const buf = kmBuffers[i];
        scheduledItems.push({ buffer: buf, startSec: cursor });
        cursor += buf.duration / speed;
        if (i + 1 < kmBuffers.length) {
          cursor += 0.15;
        }
      }
      const kmEnd = cursor;

      if (kmBuffers.length > 0 && enBuffers.length > 0) {
        cursor += 1.0; // 1.0s pause between Khmer and English
      }

      const enStart = cursor;
      for (let i = 0; i < enBuffers.length; i += 1) {
        const buf = enBuffers[i];
        scheduledItems.push({ buffer: buf, startSec: cursor });
        cursor += buf.duration / speed;
        if (i + 1 < enBuffers.length) {
          cursor += 0.15;
        }
      }
      const enEnd = cursor;

      const totalDuration = Math.max(0.5, cursor + 0.25);
      const totalSamples = Math.max(1, Math.ceil(totalDuration * 24000));
      const offlineCtx = new OfflineAudioContext(1, totalSamples, 24000);

      if (includeChime) {
        const notes = [
          { freq: 392.0, offset: 0.0, duration: 0.58 },
          { freq: 493.88, offset: 0.42, duration: 0.62 },
          { freq: 587.33, offset: 0.84, duration: 0.72 },
        ];
        const chimeGainLevel = 0.2;
        for (const note of notes) {
          const start = note.offset;
          const end = start + note.duration;
          const oscFundamental = offlineCtx.createOscillator();
          const oscHarmonic = offlineCtx.createOscillator();
          const gain = offlineCtx.createGain();
          const harmonicGain = offlineCtx.createGain();

          oscFundamental.type = "sine";
          oscFundamental.frequency.setValueAtTime(note.freq, start);
          oscHarmonic.type = "triangle";
          oscHarmonic.frequency.setValueAtTime(note.freq * 2, start);

          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.linearRampToValueAtTime(chimeGainLevel, start + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, end);

          harmonicGain.gain.setValueAtTime(0.0001, start);
          harmonicGain.gain.linearRampToValueAtTime(chimeGainLevel * 0.16, start + 0.02);
          harmonicGain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration * 0.65);

          oscFundamental.connect(gain);
          oscHarmonic.connect(harmonicGain);
          harmonicGain.connect(gain);
          gain.connect(offlineCtx.destination);

          oscFundamental.start(start);
          oscHarmonic.start(start);
          oscFundamental.stop(end + 0.02);
          oscHarmonic.stop(end + 0.02);
        }
      }

      if (scheduledItems.length > 0) {
        const highPass = offlineCtx.createBiquadFilter();
        highPass.type = "highpass";
        highPass.frequency.value = 85;

        const warmth = offlineCtx.createBiquadFilter();
        warmth.type = "lowshelf";
        warmth.frequency.value = 190;
        warmth.gain.value = 3.0;

        const presence = offlineCtx.createBiquadFilter();
        presence.type = "peaking";
        presence.frequency.value = 2750;
        presence.Q.value = 1.1;
        presence.gain.value = paBoost > 1 ? 4.5 : 2.0;

        const compressor = offlineCtx.createDynamicsCompressor();
        compressor.threshold.value = -22;
        compressor.knee.value = 12;
        compressor.ratio.value = 4.5;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.18;

        const makeupGain = offlineCtx.createGain();
        makeupGain.gain.value = paBoost;

        const limiter = offlineCtx.createDynamicsCompressor();
        limiter.threshold.value = -1.0;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.001;
        limiter.release.value = 0.08;

        highPass.connect(warmth);
        warmth.connect(presence);
        presence.connect(compressor);
        compressor.connect(makeupGain);
        makeupGain.connect(limiter);
        limiter.connect(offlineCtx.destination);

        for (const item of scheduledItems) {
          // Peak-normalize quiet TTS audio before entering the PA chain
          const chan = item.buffer.getChannelData(0);
          let maxAbs = 0;
          for (let i = 0; i < chan.length; i += 1) {
            const abs = Math.abs(chan[i]);
            if (abs > maxAbs) maxAbs = abs;
          }
          const normGainVal = maxAbs > 0.005 ? Math.min(3.5, 0.9 / maxAbs) : 1;

          const normGain = offlineCtx.createGain();
          normGain.gain.value = normGainVal;

          const source = offlineCtx.createBufferSource();
          source.buffer = item.buffer;
          source.playbackRate.value = speed;

          source.connect(normGain);
          normGain.connect(highPass);
          source.start(item.startSec);
        }
      }

      const renderedBuffer = await offlineCtx.startRendering();
      const wavBlob = audioBufferToWavBlob(renderedBuffer);
      const entry: RenderedMasterEntry = {
        wavBlob,
        buffer: renderedBuffer,
        timeline: {
          chimeEnd,
          kmStart,
          kmEnd,
          enStart,
          enEnd,
          totalDuration,
        },
      };

      renderedCacheRef.current.set(renderKey, entry);
      if (renderedCacheRef.current.size > 16) {
        const oldest = renderedCacheRef.current.keys().next().value;
        if (oldest) renderedCacheRef.current.delete(oldest);
      }
      return entry;
    },
    [paBoost, speed]
  );

  const stageFromTime = useCallback(
    (t: number, timeline: MasterTimeline, includeChime: boolean): PlaybackStage => {
      if (includeChime) {
        if (t < timeline.chimeEnd) return "chime";
        if (t < timeline.kmStart) return "chime_pause";
      }
      if (timeline.kmEnd > timeline.kmStart && t < timeline.kmEnd) {
        return "speaking_km";
      }
      if (
        timeline.kmEnd > timeline.kmStart &&
        timeline.enEnd > timeline.enStart &&
        t < timeline.enStart
      ) {
        return "inter_pause";
      }
      if (timeline.enEnd > timeline.enStart && t <= timeline.enEnd + 0.3) {
        return "speaking_en";
      }
      return "speaking_en";
    },
    []
  );

  const updateMasteredUrl = useCallback((wavBlob: Blob): string => {
    if (masteredUrlRef.current) {
      URL.revokeObjectURL(masteredUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(wavBlob);
    masteredUrlRef.current = nextUrl;
    setMasteredAudioUrl(nextUrl);
    if (playerAudioRef.current) {
      playerAudioRef.current.src = nextUrl;
    }
    return nextUrl;
  }, []);

  const playMasteredEntry = useCallback(
    async (
      rendered: RenderedMasterEntry,
      wavUrl: string,
      includeChime: boolean,
      runId: number
    ): Promise<boolean> => {
      if (runIdRef.current !== runId) return false;
      setStage(stageFromTime(0, rendered.timeline, includeChime));

      const audio = playerAudioRef.current ?? new Audio();
      playerAudioRef.current = audio;

      try {
        const finished = await new Promise<boolean>((resolve, reject) => {
          if (runIdRef.current !== runId) {
            resolve(false);
            return;
          }

          audio.pause();
          if (audio.src !== wavUrl) {
            audio.src = wavUrl;
          }
          audio.volume = volume;
          audio.currentTime = 0;

          audio.ontimeupdate = () => {
            if (runIdRef.current !== runId) return;
            setStage(stageFromTime(audio.currentTime, rendered.timeline, includeChime));
          };
          audio.onended = () => {
            audio.ontimeupdate = null;
            resolve(runIdRef.current === runId);
          };
          audio.onerror = () => {
            audio.ontimeupdate = null;
            reject(new Error("HTMLAudioElement failed to play mastered WAV."));
          };

          audio.play().catch((err) => {
            audio.ontimeupdate = null;
            reject(err instanceof Error ? err : new Error("Playback blocked by browser."));
          });
        });
        return finished;
      } catch {
        // Fallback: play rendered AudioBuffer directly via unlocked Web Audio context
        const ctx = await getOrCreateAudioContext();
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
        if (ctx.state !== "running") {
          throw new Error(
            "Browser blocked audio autoplay. Click the Play button on the Mastered Audio bar below."
          );
        }

        return new Promise<boolean>((resolve) => {
          if (runIdRef.current !== runId) {
            resolve(false);
            return;
          }

          const source = ctx.createBufferSource();
          source.buffer = rendered.buffer;
          const gain = ctx.createGain();
          gain.gain.value = volume;
          source.connect(gain);
          gain.connect(ctx.destination);
          activeSourceRef.current = source;

          const startAt = ctx.currentTime;
          activeTimelineTimerRef.current = window.setInterval(() => {
            if (runIdRef.current !== runId) return;
            const elapsed = Math.max(0, ctx.currentTime - startAt);
            setStage(stageFromTime(elapsed, rendered.timeline, includeChime));
          }, 150);

          source.onended = () => {
            if (activeTimelineTimerRef.current !== null) {
              window.clearInterval(activeTimelineTimerRef.current);
              activeTimelineTimerRef.current = null;
            }
            if (activeSourceRef.current === source) {
              activeSourceRef.current = null;
            }
            resolve(runIdRef.current === runId);
          };

          source.start(0);
        });
      }
    },
    [getOrCreateAudioContext, stageFromTime, volume]
  );

  const speakBrowserNatural = useCallback(
    (text: string, lang: "km" | "en", runId: number): Promise<boolean> => {
      return new Promise((resolve, reject) => {
        if (runIdRef.current !== runId) {
          resolve(false);
          return;
        }
        if (typeof window === "undefined" || !("speechSynthesis" in window)) {
          reject(new Error("Browser speech synthesis is unavailable."));
          return;
        }

        const chosenVoice =
          lang === "km"
            ? browserVoices.kmVoices.find((v) => v.name === selectedBrowserKmVoiceName) ??
              browserVoices.kmVoice
            : browserVoices.enVoice;

        if (!chosenVoice) {
          reject(
            new Error(
              lang === "km"
                ? "No Khmer voice found in this browser. Open in Microsoft Edge for free Sreymom/Piseth Natural voices, or connect a free Gemini Neural key."
                : "No English voice found in this browser."
            )
          );
          return;
        }

        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang;
        utterance.rate = speed;
        utterance.volume = volume;

        utterance.onend = () => resolve(runIdRef.current === runId);
        utterance.onerror = (ev) => {
          if (runIdRef.current !== runId || ev.error === "canceled" || ev.error === "interrupted") {
            resolve(false);
          } else {
            reject(new Error(`Browser voice error: ${ev.error}`));
          }
        };

        window.speechSynthesis.speak(utterance);
      });
    },
    [browserVoices.enVoice, browserVoices.kmVoice, browserVoices.kmVoices, selectedBrowserKmVoiceName, speed, volume]
  );

  const resolveCloudEngineParam = useCallback((): CloudVoiceEngine => {
    if (voiceSource === "cloud_standard") return "google_standard";
    if (voiceSource === "cloud_neural") {
      if (
        engineStatus?.preferredEngine &&
        engineStatus.preferredEngine !== "auto" &&
        engineStatus.preferredEngine !== "google_standard"
      ) {
        return engineStatus.preferredEngine;
      }
      return "auto";
    }
    return engineStatus?.preferredEngine ?? "auto";
  }, [engineStatus, voiceSource]);

  const synthesizeCloudSegments = useCallback(
    async (
      mode: AnnouncementLanguageMode,
      engineOverride?: CloudVoiceEngine,
      signal?: AbortSignal
    ): Promise<TtsCacheEntry> => {
      const segments: Array<{ id: string; lang: "km" | "en"; text: string }> = [];
      if ((mode === "km_en" || mode === "km_only") && khmerTtsText) {
        segments.push({ id: "km", lang: "km", text: khmerTtsText });
      }
      if ((mode === "km_en" || mode === "en_only") && englishTtsText) {
        segments.push({ id: "en", lang: "en", text: englishTtsText });
      }

      if (segments.length === 0) {
        throw new Error("Announcement script is empty.");
      }

      const engine = engineOverride ?? resolveCloudEngineParam();
      const cacheKey = `${engine}|${engineStatus?.updatedAt ?? ""}|${mode}|${speed}|${khmerTtsText}|${englishTtsText}`;
      const cached = cacheRef.current.get(cacheKey);
      if (cached) return cached;

      const res = await fetch("/api/voice-announce/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segments, speed, engine }),
        signal,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        engineUsed?: string;
        voiceLabel?: string;
        mimeType?: "audio/wav" | "audio/mpeg";
        downloadExt?: "wav" | "mp3";
        segments?: TtsSynthesizedSegment[];
        combinedBase64Audio?: string;
      };

      if (!res.ok || !data.ok || !data.segments || !data.combinedBase64Audio) {
        throw new Error(data.message ?? "Failed to generate voice audio.");
      }

      const entry: TtsCacheEntry = {
        engineUsed: data.engineUsed ?? "google_standard",
        voiceLabel: data.voiceLabel ?? "Cloud Voice",
        mimeType: data.mimeType ?? "audio/mpeg",
        downloadExt: data.downloadExt ?? "mp3",
        segments: data.segments,
        combinedBase64Audio: data.combinedBase64Audio,
      };
      cacheRef.current.set(cacheKey, entry);
      if (cacheRef.current.size > 24) {
        const oldestKey = cacheRef.current.keys().next().value;
        if (oldestKey) cacheRef.current.delete(oldestKey);
      }
      return entry;
    },
    [engineStatus, englishTtsText, khmerTtsText, resolveCloudEngineParam, speed]
  );

  const shouldUseBrowserNatural = useMemo(() => {
    if (voiceSource === "browser_natural") return true;
    if (voiceSource === "auto" && !hasAnyCloudNeural && Boolean(browserVoices.kmVoice)) {
      return true;
    }
    return false;
  }, [browserVoices.kmVoice, hasAnyCloudNeural, voiceSource]);

  const handlePlay = useCallback(
    async (modeOverride?: AnnouncementLanguageMode, skipChime = false) => {
      stopPlayback();
      unlockAudioOnUserGesture();
      setErrorMsg(null);

      const effectiveMode = modeOverride ?? langMode;
      const effectiveRepeat = modeOverride ? 1 : repeatCount;
      const shouldChime = !skipChime && chimeEnabled;

      if (plateNumber.trim()) {
        savePlateChip(plateNumber);
      }

      const runId = ++runIdRef.current;

      if (voiceSource === "cloud_neural" && !hasAnyCloudNeural) {
        setShowSetupModal(true);
        setErrorMsg("Connect a free Gemini Neural key or Azure Speech key in Neural Voice Setup first.");
        return;
      }

      try {
        if (shouldUseBrowserNatural) {
          const wantKm = (effectiveMode === "km_en" || effectiveMode === "km_only") && Boolean(khmerTtsText);
          const wantEn = (effectiveMode === "km_en" || effectiveMode === "en_only") && Boolean(englishTtsText);
          if (wantKm && !browserVoices.kmVoice) {
            throw new Error(
              "No Khmer Natural voice detected in this browser. Open in Microsoft Edge for built-in Sreymom/Piseth Natural voices, or connect a free Gemini Neural key."
            );
          }

          setActiveVoiceLabel(
            `Browser Natural (${browserVoices.kmVoice?.name.replace(/Microsoft | Online \(Natural\)/g, "") || "Sreymom"})`
          );

          for (let pass = 0; pass < effectiveRepeat; pass += 1) {
            if (shouldChime) {
              setStage("chime");
              const okChime = await playAirportChime(runId);
              if (!okChime) return;
              setStage("chime_pause");
              const okPause = await waitMs(500, runId);
              if (!okPause) return;
            }
            if (wantKm) {
              setStage("speaking_km");
              const okKm = await speakBrowserNatural(khmerTtsText, "km", runId);
              if (!okKm) return;
            }
            if (wantKm && wantEn) {
              setStage("inter_pause");
              const okInter = await waitMs(1000, runId);
              if (!okInter) return;
            }
            if (wantEn) {
              setStage("speaking_en");
              const okEn = await speakBrowserNatural(englishTtsText, "en", runId);
              if (!okEn) return;
            }
            if (pass + 1 < effectiveRepeat) {
              setStage("repeat_pause");
              const okRepeat = await waitMs(2500, runId);
              if (!okRepeat) return;
            }
          }
          if (runIdRef.current === runId) setStage("idle");
          return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setStage("loading");

        const tts = await synthesizeCloudSegments(effectiveMode, undefined, controller.signal);
        if (runIdRef.current !== runId) return;

        const rendered = await renderMasteredAnnouncementWav(tts, shouldChime);
        if (runIdRef.current !== runId) return;

        const wavUrl = updateMasteredUrl(rendered.wavBlob);
        setActiveVoiceLabel(tts.voiceLabel);

        for (let pass = 0; pass < effectiveRepeat; pass += 1) {
          const okPlay = await playMasteredEntry(rendered, wavUrl, shouldChime, runId);
          if (!okPlay) return;

          if (pass + 1 < effectiveRepeat) {
            setStage("repeat_pause");
            const okRepeat = await waitMs(2500, runId);
            if (!okRepeat) return;
          }
        }

        if (runIdRef.current === runId) {
          setStage("idle");
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") {
          return;
        }
        if (runIdRef.current === runId) {
          setStage("idle");
          setErrorMsg(err instanceof Error ? err.message : "Voice playback failed.");
        }
      }
    },
    [
      browserVoices.kmVoice,
      chimeEnabled,
      englishTtsText,
      hasAnyCloudNeural,
      khmerTtsText,
      langMode,
      plateNumber,
      playAirportChime,
      playMasteredEntry,
      renderMasteredAnnouncementWav,
      repeatCount,
      savePlateChip,
      shouldUseBrowserNatural,
      speakBrowserNatural,
      stopPlayback,
      synthesizeCloudSegments,
      unlockAudioOnUserGesture,
      updateMasteredUrl,
      voiceSource,
      waitMs,
    ]
  );

  const handleTestChime = useCallback(async () => {
    stopPlayback();
    unlockAudioOnUserGesture();
    setErrorMsg(null);
    const runId = ++runIdRef.current;
    setStage("chime");
    try {
      await playAirportChime(runId);
    } finally {
      if (runIdRef.current === runId) {
        setStage("idle");
      }
    }
  }, [playAirportChime, stopPlayback, unlockAudioOnUserGesture]);

  const handleDownloadAudio = useCallback(async () => {
    setErrorMsg(null);
    setIsDownloading(true);
    try {
      const tts = await synthesizeCloudSegments(langMode);
      const rendered = await renderMasteredAnnouncementWav(tts, chimeEnabled);
      const url = updateMasteredUrl(rendered.wavBlob);
      const safeSlug = `${originLoc.englishName}-${destLoc.englishName}-${departureTime}`
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const link = document.createElement("a");
      link.href = url;
      link.download = `KS-Voice-${safeSlug || "Announcement"}.wav`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to download voice file.");
    } finally {
      setIsDownloading(false);
    }
  }, [
    chimeEnabled,
    departureTime,
    destLoc.englishName,
    langMode,
    originLoc.englishName,
    renderMasteredAnnouncementWav,
    synthesizeCloudSegments,
    updateMasteredUrl,
  ]);

  const handleSaveEngineConfig = async (
    e: React.FormEvent,
    clearFlags?: { clearGeminiKey?: boolean; clearAzureKey?: boolean; clearAiGatewayKey?: boolean }
  ) => {
    e.preventDefault();
    setSetupError(null);
    setSetupSavedNotice(null);
    setSavingSetup(true);

    try {
      const res = await fetch("/api/voice-announce/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferredEngine: formPreferredEngine,
          geminiApiKey: formGeminiKey.trim() || undefined,
          geminiVoice: formGeminiVoice,
          azureSpeechKey: formAzureKey.trim() || undefined,
          azureSpeechRegion: formAzureRegion.trim() || "southeastasia",
          azureKhmerVoice: formAzureKmVoice,
          azureEnglishVoice: formAzureEnVoice,
          aiGatewayApiKey: formGatewayKey.trim() || undefined,
          aiGatewayModel: formGatewayModel.trim() || "google/gemini-3.8-flash-tts",
          ...clearFlags,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        status?: PublicVoiceEngineStatus;
      };
      if (!res.ok || !data.ok || !data.status) {
        throw new Error(data.message ?? "Failed to save neural voice configuration.");
      }

      setEngineStatus(data.status);
      setFormGeminiKey("");
      setFormAzureKey("");
      setFormGatewayKey("");
      cacheRef.current.clear();

      if (data.status.hasGeminiKey || data.status.hasAzureKey || data.status.hasAiGatewayKey) {
        setVoiceSource("auto");
      }
      setSetupSavedNotice("Saved team-wide Neural Voice settings.");
      if (!clearFlags) {
        setShowSetupModal(false);
      }
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSavingSetup(false);
    }
  };

  const handleFetchTrips = useCallback(
    async (overrideOriginId?: number, overrideDestId?: number) => {
      const oId = overrideOriginId ?? originLoc.bookmebusId;
      const dId = overrideDestId ?? destLoc.bookmebusId;
      if (!oId || !dId) {
        setTrips([]);
        setTripsInfo("BookMeBus trip lookup is unavailable for this island/pier route.");
        return;
      }

      setIsLoadingTrips(true);
      setTripsInfo(null);
      try {
        const bmbDate = toBookMeBusDate(tripIsoDate) || initialTodayDates.bookmebusDate;
        const params = new URLSearchParams({
          origin: String(oId),
          destination: String(dId),
          date: bmbDate,
          includeNotes: "0",
        });
        const res = await fetch(`/api/bookmebus/boarding?${params.toString()}`);
        const data = (await res.json()) as BoardingGridResponse;
        if (!data.authenticated) {
          setTrips([]);
          setTripsInfo("BookMeBus session expired. Use manual time/plate or reconnect BookMeBus.");
          return;
        }
        setTrips(data.trips ?? []);
        if ((data.trips ?? []).length === 0) {
          setTripsInfo(
            `No BookMeBus trips found for ${originLoc.englishName} → ${destLoc.englishName} on ${bmbDate}.`
          );
        } else {
          setTripsInfo(`Loaded ${data.trips.length} live departure(s). Tap a time to fill.`);
        }
      } catch (err) {
        setTripsInfo(err instanceof Error ? err.message : "Failed to load BookMeBus trips.");
      } finally {
        setIsLoadingTrips(false);
      }
    },
    [
      destLoc.bookmebusId,
      destLoc.englishName,
      initialTodayDates.bookmebusDate,
      originLoc.bookmebusId,
      originLoc.englishName,
      tripIsoDate,
    ]
  );

  const handleSelectLiveTrip = useCallback(
    async (trip: BoardingTripOption) => {
      setSelectedTripId(trip.tripId);
      setDepartureTime(trip.departureTime);
      if (!originLoc.bookmebusId || !destLoc.bookmebusId) return;
      try {
        const bmbDate = toBookMeBusDate(tripIsoDate) || initialTodayDates.bookmebusDate;
        const params = new URLSearchParams({
          origin: String(originLoc.bookmebusId),
          destination: String(destLoc.bookmebusId),
          date: bmbDate,
          tripId: String(trip.tripId),
          time: trip.departureTime,
          includeNotes: "0",
        });
        const res = await fetch(`/api/bookmebus/boarding?${params.toString()}`);
        const data = (await res.json()) as BoardingGridResponse;
        if (data.plateNumber && data.plateNumber.trim()) {
          setPlateNumber(data.plateNumber.trim().toUpperCase());
          setTripsInfo(
            `Filled ${trip.departureTime} • Plate ${data.plateNumber.trim().toUpperCase()}`
          );
        } else {
          setTripsInfo(`Filled ${trip.departureTime} (no check-in plate on BookMeBus yet).`);
        }
      } catch {
        // departureTime is already populated
      }
    },
    [destLoc.bookmebusId, initialTodayDates.bookmebusDate, originLoc.bookmebusId, tripIsoDate]
  );

  const activeEngineBadge = useMemo(() => {
    if (voiceSource === "browser_natural" || shouldUseBrowserNatural) {
      if (browserVoices.kmVoice) {
        return {
          text: `✨ Edge Natural (${browserVoices.kmVoice.name.includes("Piseth") ? "Piseth" : "Sreymom"})`,
          isNeural: true,
        };
      }
      return { text: "⚠ Edge Voice Not Detected", isNeural: false };
    }
    if (voiceSource === "cloud_standard") {
      return { text: "📢 PA-Boosted Standard", isNeural: false };
    }
    if (engineStatus?.hasGeminiKey && (engineStatus.preferredEngine === "auto" || engineStatus.preferredEngine === "gemini")) {
      return { text: `✨ Gemini Neural (${engineStatus.geminiVoice})`, isNeural: true };
    }
    if (engineStatus?.hasAzureKey && (engineStatus.preferredEngine === "auto" || engineStatus.preferredEngine === "azure")) {
      return {
        text: `✨ Azure Neural (${engineStatus.azureKhmerVoice === "km-KH-PisethNeural" ? "Piseth" : "Sreymom"})`,
        isNeural: true,
      };
    }
    if (engineStatus?.hasAiGatewayKey) {
      return { text: `✨ AI Gateway (${engineStatus.aiGatewayModel})`, isNeural: true };
    }
    return { text: "⚡ Upgrade to Neural Voice (Free Key)", isNeural: false };
  }, [browserVoices.kmVoice, engineStatus, shouldUseBrowserNatural, voiceSource]);

  const isBusy = stage !== "idle";

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {embedded && onCloseEmbedded && (
              <button
                type="button"
                onClick={onCloseEmbedded}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ← Back to Booking Workspace
              </button>
            )}
            <span className="rounded-md bg-sky-100 px-2 py-0.5 text-[11px] font-bold tracking-wide text-sky-800 dark:bg-sky-950/80 dark:text-sky-200">
              🔊 LOBBY PA
            </span>
            <div>
              <h2 className="text-sm font-bold tracking-tight sm:text-base">
                Lobby Boarding Voice Announcer (Khmer + English)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                🔔 1.5s Soft Chime + 0.5s Pause → 🇰🇭 Khmer → 1.0s Pause → 🇬🇧 English • PA
                Broadcast Mastering
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isBusy && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800 dark:bg-sky-950/80 dark:text-sky-200">
                <span className="h-2 w-2 animate-pulse rounded-full bg-sky-500" />
                {formatStageLabel(stage)}
                {activeVoiceLabel ? ` (${activeVoiceLabel})` : ""}
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setSetupError(null);
                setSetupSavedNotice(null);
                setShowSetupModal(true);
              }}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                activeEngineBadge.isNeural
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                  : "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
              )}
            >
              🔑 {activeEngineBadge.text}
            </button>

            <button
              type="button"
              onClick={() => void handleTestChime()}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              🔔 Test Chime
            </button>
          </div>
        </div>

        {/* Voice Engine & Broadcast Source Selector */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Voice Engine:
            </span>
            {(
              [
                { id: "auto", label: "✨ Auto Best Voice" },
                { id: "cloud_neural", label: "🌟 Cloud Neural (Gemini / Azure)" },
                { id: "browser_natural", label: "🖥 Edge Natural (Sreymom / Piseth)" },
                { id: "cloud_standard", label: "📢 PA-Boosted Standard" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setVoiceSource(opt.id)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
                  voiceSource === opt.id
                    ? "border-sky-600 bg-sky-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {shouldUseBrowserNatural ? (
              browserVoices.kmVoice ? (
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  ✓ Detected {browserVoices.kmVoice.name}
                  {browserVoices.kmVoices.length > 1 && (
                    <select
                      value={selectedBrowserKmVoiceName}
                      onChange={(e) => setSelectedBrowserKmVoiceName(e.target.value)}
                      className="ml-2 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {browserVoices.kmVoices.map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  )}
                </span>
              ) : (
                <span className="text-amber-700 dark:text-amber-300">
                  Open in Microsoft Edge for free built-in Khmer Sreymom/Piseth Natural voices, or{" "}
                  <button
                    type="button"
                    onClick={() => setShowSetupModal(true)}
                    className="font-semibold underline"
                  >
                    add a free Gemini Neural key
                  </button>
                  .
                </span>
              )
            ) : !hasAnyCloudNeural && voiceSource === "auto" ? (
              <span>
                Tip: Add a free{" "}
                <button
                  type="button"
                  onClick={() => setShowSetupModal(true)}
                  className="font-semibold text-sky-600 underline dark:text-sky-400"
                >
                  Gemini Neural API key
                </button>{" "}
                or open in <strong>Microsoft Edge</strong> for studio-quality Khmer neural voices.
              </span>
            ) : (
              <span>Active: {activeEngineBadge.text}</span>
            )}
          </div>
        </div>

        {/* Optional Live BookMeBus Quick-Fill Bar */}
        {canUseBookMeBus && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Live BookMeBus Trips:
            </span>
            <input
              type="date"
              value={tripIsoDate}
              onChange={(e) => setTripIsoDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="button"
              disabled={isLoadingTrips}
              onClick={() => void handleFetchTrips()}
              className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
            >
              {isLoadingTrips ? "Loading Trips..." : "Fetch Today's Trips"}
            </button>

            {trips.map((trip) => (
              <button
                key={trip.tripId}
                type="button"
                onClick={() => void handleSelectLiveTrip(trip)}
                className={cn(
                  "rounded-lg border px-2 py-1 text-xs font-semibold transition",
                  selectedTripId === trip.tripId
                    ? "border-sky-600 bg-sky-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                )}
              >
                {trip.departureTime}
              </button>
            ))}

            {tripsInfo && (
              <span className="text-xs text-slate-500 dark:text-slate-400">{tripsInfo}</span>
            )}
          </div>
        )}
      </div>

      {isAutomatedPreviewTab && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <span>
            🔇 <strong>Automated preview tabs mute computer speaker output.</strong> Open{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono dark:bg-amber-900/60">
              {typeof window !== "undefined" ? window.location.origin : "http://localhost:3000"}
            </code>{" "}
            in <strong>Microsoft Edge</strong> or <strong>Google Chrome</strong> to hear live
            speaker audio (Edge also includes free Khmer Sreymom/Piseth Natural voices).
          </span>
          <button
            type="button"
            onClick={() => {
              const url =
                typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
              void navigator.clipboard?.writeText(url).then(() => {
                setCopiedLocalUrl(true);
                window.setTimeout(() => setCopiedLocalUrl(false), 2000);
              });
            }}
            className="shrink-0 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
          >
            {copiedLocalUrl ? "✓ Copied!" : "📋 Copy App URL"}
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="ml-4 font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Builder Controls Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {/* Preset Category Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "pre_boarding", label: "⏱ Pre-Boarding Countdown" },
                { id: "now_boarding", label: "🚐 Now Boarding" },
                { id: "final_call", label: "📣 Final Boarding Call" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                  preset === item.id
                    ? "border-sky-600 bg-sky-600 text-white shadow-xs"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {preset === "pre_boarding" && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Depart in:
              </span>
              {[5, 10, 15, 20].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMinutesToDeparture(m)}
                  className={cn(
                    "rounded-md border px-2 py-1 text-xs font-semibold transition",
                    minutesToDeparture === m
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  )}
                >
                  {m} min
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Route, Time & Vehicle Grid */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Route Origin -> Destination */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Route (Origin → Destination)
            </label>
            <div className="flex items-center gap-1.5">
              <select
                value={originKey}
                onChange={(e) => setOriginKey(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
              >
                {VOICE_LOCATIONS.map((loc) => (
                  <option key={loc.key} value={loc.key}>
                    {loc.englishName} ({loc.khmerName})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  const prevOrigin = originKey;
                  setOriginKey(destinationKey);
                  setDestinationKey(prevOrigin);
                }}
                title="Swap Origin & Destination"
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
              >
                ⇄
              </button>

              <select
                value={destinationKey}
                onChange={(e) => setDestinationKey(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
              >
                {VOICE_LOCATIONS.map((loc) => (
                  <option key={loc.key} value={loc.key}>
                    {loc.englishName} ({loc.khmerName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Departure Time */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Departure Time
            </label>
            <input
              type="text"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              placeholder="e.g. 09:00 AM"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex flex-wrap gap-1">
              {QUICK_TIME_CHIPS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDepartureTime(t)}
                  className={cn(
                    "rounded border px-1.5 py-0.5 text-[11px] font-medium transition",
                    departureTime.trim().toUpperCase() === t
                      ? "border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Vehicle Plate Number */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Vehicle Plate Number (Optional)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="e.g. 2AK 57-01"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold uppercase dark:border-slate-700 dark:bg-slate-800"
              />
              {plateNumber && (
                <button
                  type="button"
                  onClick={() => setPlateNumber("")}
                  title="Clear plate number"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                disabled={!plateNumber.trim()}
                onClick={() => savePlateChip(plateNumber)}
                className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-40 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300"
              >
                + Save Plate
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {recentPlates.map((plate) => (
                <span
                  key={plate}
                  className={cn(
                    "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold",
                    plateNumber.trim().toUpperCase() === plate
                      ? "border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                      : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setPlateNumber(plate)}
                    className="hover:underline"
                  >
                    {plate}
                  </button>
                  <button
                    type="button"
                    onClick={() => removePlateChip(plate)}
                    aria-label={`Remove ${plate}`}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Sound, PA Mastering & Voice Settings Row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800">
              <input
                type="checkbox"
                checked={chimeEnabled}
                onChange={(e) => setChimeEnabled(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-sky-600"
              />
              🔔 Chime (1.5s + 0.5s pause)
            </label>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
              {(
                [
                  { id: "km_en", label: "🇰🇭 + 🇬🇧 Khmer → English" },
                  { id: "km_only", label: "🇰🇭 Khmer Only" },
                  { id: "en_only", label: "🇬🇧 English Only" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLangMode(opt.id)}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    langMode === opt.id
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
              {(
                [
                  { id: 1 as const, label: "Normal (100%)" },
                  { id: 1.65 as const, label: "🔊 PA Boost (165%)" },
                  { id: 2.2 as const, label: "📣 Loud Lobby (220%)" },
                ] as const
              ).map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => setPaBoost(lvl.id)}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    paBoost === lvl.id
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  {lvl.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setSpeed(1)}
                className={cn(
                  "rounded-md px-2 py-1 font-semibold transition",
                  speed === 1
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-600 dark:text-slate-300"
                )}
              >
                Natural (1.0×)
              </button>
              <button
                type="button"
                onClick={() => setSpeed(0.94)}
                className={cn(
                  "rounded-md px-2 py-1 font-semibold transition",
                  speed === 0.94
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-600 dark:text-slate-300"
                )}
              >
                Gentle (0.94×)
              </button>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setRepeatCount(1)}
                className={cn(
                  "rounded-md px-2 py-1 font-semibold transition",
                  repeatCount === 1
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-600 dark:text-slate-300"
                )}
              >
                1× Once
              </button>
              <button
                type="button"
                onClick={() => setRepeatCount(2)}
                className={cn(
                  "rounded-md px-2 py-1 font-semibold transition",
                  repeatCount === 2
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-600 dark:text-slate-300"
                )}
              >
                2× Repeat
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Volume: {Math.round(volume * 100)}%</span>
            <input
              type="range"
              min={0.5}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-24 accent-sky-600"
            />
          </label>
        </div>

        {/* Primary Playback Console */}
        <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => void handlePlay()}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition",
              isBusy ? "bg-sky-700 hover:bg-sky-800" : "bg-sky-600 hover:bg-sky-700"
            )}
          >
            {isBusy ? `🔊 ${formatStageLabel(stage)}` : "🔊 Play Lobby Announcement"}
          </button>

          <button
            type="button"
            disabled={!isBusy}
            onClick={stopPlayback}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300"
          >
            ⏹ Stop
          </button>

          <button
            type="button"
            disabled={isDownloading}
            onClick={() => void handleDownloadAudio()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {isDownloading ? "Generating Mastered WAV..." : "⬇ Download Mastered WAV"}
          </button>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {masteredAudioUrl ? "Mastered Audio:" : "Audio Player:"}
            </span>
            <audio ref={playerAudioRef} controls className="h-8 max-w-[260px]" />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            💡 If the player timer advances with no sound inside an IDE preview pane, open this
            page in <strong>Microsoft Edge</strong> or <strong>Google Chrome</strong> for full
            speaker output.
          </span>
          <button
            type="button"
            onClick={() => {
              const url =
                typeof window !== "undefined" ? window.location.href : "http://localhost:3000";
              void navigator.clipboard?.writeText(url).then(() => {
                setCopiedLocalUrl(true);
                window.setTimeout(() => setCopiedLocalUrl(false), 2000);
              });
            }}
            className="shrink-0 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {copiedLocalUrl ? "✓ Copied URL!" : "📋 Copy URL for Edge / Chrome"}
          </button>
        </div>
      </div>

      {/* Dual Live Editable Script Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Khmer Card */}
        <div
          className={cn(
            "rounded-2xl border bg-white p-4 shadow-xs transition dark:bg-slate-900",
            stage === "speaking_km"
              ? "border-emerald-500 ring-2 ring-emerald-400/40"
              : "border-slate-200 dark:border-slate-800"
          )}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                🇰🇭 Khmer Announcement (ភាសាខ្មែរ)
              </span>
              {stage === "speaking_km" && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                  Speaking Now
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {khmerOverride !== null && (
                <button
                  type="button"
                  onClick={() => setKhmerOverride(null)}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                >
                  Edited • ↺ Reset Auto
                </button>
              )}
              <button
                type="button"
                onClick={() => void handlePlay("km_only", true)}
                className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                ▶ Test Khmer Only
              </button>
            </div>
          </div>
          <textarea
            rows={7}
            value={khmerText}
            onChange={(e) => setKhmerOverride(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {khmerOverride === null && (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Auto-optimized for clear Khmer pronunciation (phonetic plate &amp; time). Edit above
              anytime to customize.
            </p>
          )}
        </div>

        {/* English Card */}
        <div
          className={cn(
            "rounded-2xl border bg-white p-4 shadow-xs transition dark:bg-slate-900",
            stage === "speaking_en"
              ? "border-blue-500 ring-2 ring-blue-400/40"
              : "border-slate-200 dark:border-slate-800"
          )}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                🇬🇧 English Announcement
              </span>
              {stage === "speaking_en" && (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
                  Speaking Now
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {englishOverride !== null && (
                <button
                  type="button"
                  onClick={() => setEnglishOverride(null)}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                >
                  Edited • ↺ Reset Auto
                </button>
              )}
              <button
                type="button"
                onClick={() => void handlePlay("en_only", true)}
                className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
              >
                ▶ Test English Only
              </button>
            </div>
          </div>
          <textarea
            rows={7}
            value={englishText}
            onChange={(e) => setEnglishOverride(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {englishOverride === null && (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Plays 1.0s after Khmer finishes so international guests hear route, plate, and
              valuables reminder clearly.
            </p>
          )}
        </div>
      </div>

      {/* Team Neural Voice Setup Modal */}
      {showSetupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold">🔑 Neural Voice Engine Setup (Team-Synced)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Saved once in Neon DB so every counter laptop/tablet gets natural Neural voices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSetupModal(false)}
                className="rounded-lg px-2 py-1 text-sm font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ×
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEngineConfig(e)} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Preferred Cloud Engine Order
                </label>
                <select
                  value={formPreferredEngine}
                  onChange={(e) => setFormPreferredEngine(e.target.value as CloudVoiceEngine)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="auto">Auto (Gemini Neural → Azure Neural → AI Gateway → Standard)</option>
                  <option value="gemini">Google Gemini 2.5 Flash Neural TTS</option>
                  <option value="azure">Microsoft Azure Neural (Sreymom / Piseth)</option>
                  <option value="vercel_gateway">Vercel AI Gateway Speech</option>
                  <option value="google_standard">Standard Cloud (PA-Boosted)</option>
                </select>
              </div>

              {/* Option 1: Gemini Neural TTS */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 dark:border-emerald-900/70 dark:bg-emerald-950/20">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    Option 1 (Recommended — Free Tier): Google Gemini Neural TTS
                  </span>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-emerald-700 underline dark:text-emerald-300"
                  >
                    Get Free Gemini Key ↗
                  </a>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Gemini API Key{" "}
                      {engineStatus?.hasGeminiKey && (
                        <span className="font-mono text-emerald-700 dark:text-emerald-300">
                          (Saved {engineStatus.geminiKeyHint})
                        </span>
                      )}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        value={formGeminiKey}
                        onChange={(e) => setFormGeminiKey(e.target.value)}
                        placeholder={engineStatus?.hasGeminiKey ? "Enter new key to replace" : "AIza..."}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      {engineStatus?.hasGeminiKey && (
                        <button
                          type="button"
                          onClick={(e) =>
                            void handleSaveEngineConfig(e, { clearGeminiKey: true })
                          }
                          className="rounded-lg border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Announcer Voice
                    </label>
                    <select
                      value={formGeminiVoice}
                      onChange={(e) => setFormGeminiVoice(e.target.value as GeminiVoiceName)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      {GEMINI_VOICE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Option 2: Azure Cognitive Services Neural */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  Option 2: Microsoft Azure Neural Speech (SreymomNeural / PisethNeural)
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Azure Speech Key{" "}
                      {engineStatus?.hasAzureKey && (
                        <span className="font-mono text-emerald-700 dark:text-emerald-300">
                          (Saved {engineStatus.azureKeyHint})
                        </span>
                      )}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        value={formAzureKey}
                        onChange={(e) => setFormAzureKey(e.target.value)}
                        placeholder={engineStatus?.hasAzureKey ? "Enter new key to replace" : "Azure Speech Key"}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      {engineStatus?.hasAzureKey && (
                        <button
                          type="button"
                          onClick={(e) => void handleSaveEngineConfig(e, { clearAzureKey: true })}
                          className="rounded-lg border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Azure Region
                    </label>
                    <input
                      type="text"
                      value={formAzureRegion}
                      onChange={(e) => setFormAzureRegion(e.target.value)}
                      placeholder="southeastasia"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Khmer Voice
                    </label>
                    <select
                      value={formAzureKmVoice}
                      onChange={(e) => setFormAzureKmVoice(e.target.value as AzureKhmerVoiceName)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="km-KH-SreymomNeural">Sreymom (Female Neural)</option>
                      <option value="km-KH-PisethNeural">Piseth (Male Neural)</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      English Voice
                    </label>
                    <select
                      value={formAzureEnVoice}
                      onChange={(e) => setFormAzureEnVoice(e.target.value as AzureEnglishVoiceName)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="en-US-AvaMultilingualNeural">Ava Multilingual (Female)</option>
                      <option value="en-US-AndrewMultilingualNeural">Andrew Multilingual (Male)</option>
                      <option value="en-GB-SoniaNeural">Sonia UK (Female)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Option 3: Vercel AI Gateway */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  Option 3: Vercel AI Gateway Speech
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      AI Gateway API Key{" "}
                      {engineStatus?.hasAiGatewayKey && (
                        <span className="font-mono text-emerald-700 dark:text-emerald-300">
                          (Saved {engineStatus.aiGatewayKeyHint})
                        </span>
                      )}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        value={formGatewayKey}
                        onChange={(e) => setFormGatewayKey(e.target.value)}
                        placeholder={
                          engineStatus?.hasAiGatewayKey ? "Enter new key to replace" : "Optional (or OIDC)"
                        }
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      {engineStatus?.hasAiGatewayKey && (
                        <button
                          type="button"
                          onClick={(e) =>
                            void handleSaveEngineConfig(e, { clearAiGatewayKey: true })
                          }
                          className="rounded-lg border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Speech Model
                    </label>
                    <select
                      value={formGatewayModel}
                      onChange={(e) => setFormGatewayModel(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="google/gemini-3.8-flash-tts">google/gemini-3.8-flash-tts</option>
                      <option value="google/gemini-3.8-flash-lite-tts">
                        google/gemini-3.8-flash-lite-tts
                      </option>
                      <option value="elevenlabs/eleven-multilingual-v2">
                        elevenlabs/eleven-multilingual-v2
                      </option>
                      <option value="microsoft/mai-voice-2.1">microsoft/mai-voice-2.1</option>
                      <option value="openai/tts-1-hd">openai/tts-1-hd</option>
                    </select>
                  </div>
                </div>
              </div>

              {setupError && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  {setupError}
                </p>
              )}
              {setupSavedNotice && (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  {setupSavedNotice}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowSetupModal(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={savingSetup}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {savingSetup ? "Saving..." : "Save for All Team Devices"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
