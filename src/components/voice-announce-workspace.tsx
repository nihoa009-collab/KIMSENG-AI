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
  mimeType: "audio/mpeg";
  base64Mp3: string;
  chunkCount: number;
}

interface TtsCacheEntry {
  segments: TtsSynthesizedSegment[];
  combinedBase64Mp3: string;
}

interface StoredVoicePrefs {
  preset: AnnouncementPreset;
  langMode: AnnouncementLanguageMode;
  speed: 0.9 | 1;
  repeatCount: 1 | 2;
  chimeEnabled: boolean;
  volume: number;
}

const PREFS_STORAGE_KEY = "ks_voice_announce_prefs_v1";
const PLATES_STORAGE_KEY = "ks_voice_recent_plates_v1";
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

  // Audio settings
  const [langMode, setLangMode] = useState<AnnouncementLanguageMode>("km_en");
  const [speed, setSpeed] = useState<0.9 | 1>(0.9);
  const [repeatCount, setRepeatCount] = useState<1 | 2>(1);
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [volume, setVolume] = useState(1);

  // Manual script overrides (null = auto-generated from builder fields)
  const [khmerOverride, setKhmerOverride] = useState<string | null>(null);
  const [englishOverride, setEnglishOverride] = useState<string | null>(null);

  // Playback state
  const [stage, setStage] = useState<PlaybackStage>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  // BookMeBus quick-fill trips
  const [tripIsoDate, setTripIsoDate] = useState(initialTodayDates.isoDate);
  const [trips, setTrips] = useState<BoardingTripOption[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const [isLoadingTrips, setIsLoadingTrips] = useState(false);
  const [tripsInfo, setTripsInfo] = useState<string | null>(null);

  // Refs for cancellation & audio caching
  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeCtxRef = useRef<AudioContext | null>(null);
  const activeTimerRef = useRef<number | null>(null);
  const cacheRef = useRef<Map<string, TtsCacheEntry>>(new Map());
  const prefsHydratedRef = useRef(false);

  const canUseBookMeBus =
    bmbAuthStatus.hasSavedSession ||
    bmbAuthStatus.hasSavedCredentials ||
    bmbAuthStatus.hasEnvCredentials;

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
          if (parsed.speed === 0.9 || parsed.speed === 1) {
            setSpeed(parsed.speed);
          }
          if (parsed.repeatCount === 1 || parsed.repeatCount === 2) {
            setRepeatCount(parsed.repeatCount);
          }
          if (typeof parsed.chimeEnabled === "boolean") {
            setChimeEnabled(parsed.chimeEnabled);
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
        speed,
        repeatCount,
        chimeEnabled,
        volume,
      };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [preset, langMode, speed, repeatCount, chimeEnabled, volume]);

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
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = "";
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (activeCtxRef.current) {
      try {
        void activeCtxRef.current.close();
      } catch {
        // ignore
      }
      activeCtxRef.current = null;
    }
    setStage("idle");
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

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
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        return waitMs(1500, runId);
      }

      const ctx = new AudioCtx();
      activeCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }

      // Soft 3-note ascending airport terminal bell (G4 -> B4 -> D5) lasting ~1.5s
      const notes = [
        { freq: 392.0, offset: 0.0, duration: 0.58 },
        { freq: 493.88, offset: 0.42, duration: 0.62 },
        { freq: 587.33, offset: 0.84, duration: 0.72 },
      ];
      const now = ctx.currentTime;
      const masterGain = 0.28 * volume;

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

      const ok = await waitMs(1550, runId);
      if (activeCtxRef.current === ctx) {
        try {
          await ctx.close();
        } catch {
          // ignore
        }
        activeCtxRef.current = null;
      }
      return ok;
    },
    [volume, waitMs]
  );

  const playMp3Base64 = useCallback(
    (base64Mp3: string, runId: number): Promise<boolean> => {
      return new Promise((resolve, reject) => {
        if (runIdRef.current !== runId) {
          resolve(false);
          return;
        }

        const bytes = base64ToUint8Array(base64Mp3);
        const blob = new Blob([bytes], { type: "audio/mpeg" });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = volume;
        audio.playbackRate = speed === 0.9 ? 0.96 : 1;
        activeAudioRef.current = audio;

        const cleanup = () => {
          URL.revokeObjectURL(url);
          if (activeAudioRef.current === audio) {
            activeAudioRef.current = null;
          }
        };

        audio.onended = () => {
          cleanup();
          resolve(runIdRef.current === runId);
        };

        audio.onerror = () => {
          cleanup();
          if (runIdRef.current !== runId) {
            resolve(false);
          } else {
            reject(new Error("Browser failed to decode announcement audio."));
          }
        };

        audio.play().catch((err) => {
          cleanup();
          if (runIdRef.current !== runId) {
            resolve(false);
          } else {
            reject(err instanceof Error ? err : new Error("Audio playback blocked by browser."));
          }
        });
      });
    },
    [speed, volume]
  );

  const synthesizeSegments = useCallback(
    async (
      mode: AnnouncementLanguageMode,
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

      const cacheKey = `${mode}|${speed}|${khmerTtsText}|${englishTtsText}`;
      const cached = cacheRef.current.get(cacheKey);
      if (cached) return cached;

      const res = await fetch("/api/voice-announce/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segments, speed }),
        signal,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        segments?: TtsSynthesizedSegment[];
        combinedBase64Mp3?: string;
      };

      if (!res.ok || !data.ok || !data.segments || !data.combinedBase64Mp3) {
        throw new Error(data.message ?? "Failed to generate voice audio.");
      }

      const entry: TtsCacheEntry = {
        segments: data.segments,
        combinedBase64Mp3: data.combinedBase64Mp3,
      };
      cacheRef.current.set(cacheKey, entry);
      if (cacheRef.current.size > 24) {
        const oldestKey = cacheRef.current.keys().next().value;
        if (oldestKey) cacheRef.current.delete(oldestKey);
      }
      return entry;
    },
    [englishTtsText, khmerTtsText, speed]
  );

  const handlePlay = useCallback(
    async (modeOverride?: AnnouncementLanguageMode, skipChime = false) => {
      stopPlayback();
      setErrorMsg(null);

      const effectiveMode = modeOverride ?? langMode;
      const effectiveRepeat = modeOverride ? 1 : repeatCount;
      const shouldChime = !skipChime && chimeEnabled;

      if (plateNumber.trim()) {
        savePlateChip(plateNumber);
      }

      const runId = ++runIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      setStage("loading");

      try {
        const tts = await synthesizeSegments(effectiveMode, controller.signal);
        if (runIdRef.current !== runId) return;

        const kmSeg = tts.segments.find((s) => s.lang === "km");
        const enSeg = tts.segments.find((s) => s.lang === "en");

        for (let pass = 0; pass < effectiveRepeat; pass += 1) {
          if (shouldChime) {
            setStage("chime");
            const okChime = await playAirportChime(runId);
            if (!okChime) return;

            setStage("chime_pause");
            const okPause = await waitMs(500, runId);
            if (!okPause) return;
          }

          if (kmSeg) {
            setStage("speaking_km");
            const okKm = await playMp3Base64(kmSeg.base64Mp3, runId);
            if (!okKm) return;
          }

          if (kmSeg && enSeg) {
            setStage("inter_pause");
            const okInter = await waitMs(1000, runId);
            if (!okInter) return;
          }

          if (enSeg) {
            setStage("speaking_en");
            const okEn = await playMp3Base64(enSeg.base64Mp3, runId);
            if (!okEn) return;
          }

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
      chimeEnabled,
      langMode,
      plateNumber,
      playAirportChime,
      playMp3Base64,
      repeatCount,
      savePlateChip,
      stopPlayback,
      synthesizeSegments,
      waitMs,
    ]
  );

  const handleTestChime = useCallback(async () => {
    stopPlayback();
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
  }, [playAirportChime, stopPlayback]);

  const handleDownloadMp3 = useCallback(async () => {
    setErrorMsg(null);
    setIsDownloading(true);
    try {
      const tts = await synthesizeSegments(langMode);
      const bytes = base64ToUint8Array(tts.combinedBase64Mp3);
      const blob = new Blob([bytes], { type: "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      const safeSlug = `${originLoc.englishName}-${destLoc.englishName}-${departureTime}`
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const link = document.createElement("a");
      link.href = url;
      link.download = `KS-Voice-${safeSlug || "Announcement"}.mp3`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to download MP3.");
    } finally {
      setIsDownloading(false);
    }
  }, [departureTime, destLoc.englishName, langMode, originLoc.englishName, synthesizeSegments]);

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
          setTripsInfo(`No BookMeBus trips found for ${originLoc.englishName} → ${destLoc.englishName} on ${bmbDate}.`);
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
          setTripsInfo(`Filled ${trip.departureTime} • Plate ${data.plateNumber.trim().toUpperCase()}`);
        } else {
          setTripsInfo(`Filled ${trip.departureTime} (no check-in plate on BookMeBus yet).`);
        }
      } catch {
        // departureTime is already populated
      }
    },
    [destLoc.bookmebusId, initialTodayDates.bookmebusDate, originLoc.bookmebusId, tripIsoDate]
  );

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
                🔔 1.5s Soft Chime + 0.5s Pause → 🇰🇭 Khmer → 1.0s Pause → 🇬🇧 English
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isBusy && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800 dark:bg-sky-950/80 dark:text-sky-200">
                <span className="h-2 w-2 animate-pulse rounded-full bg-sky-500" />
                {formatStageLabel(stage)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleTestChime()}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              🔔 Test Chime
            </button>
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

        {/* Sound & Voice Settings Row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800">
              <input
                type="checkbox"
                checked={chimeEnabled}
                onChange={(e) => setChimeEnabled(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-sky-600"
              />
              🔔 Airport Chime (1.5s Ding-Dong + 0.5s pause)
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
              <button
                type="button"
                onClick={() => setSpeed(0.9)}
                className={cn(
                  "rounded-md px-2 py-1 font-semibold transition",
                  speed === 0.9
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-600 dark:text-slate-300"
                )}
              >
                Lobby Clear (0.9×)
              </button>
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
                Normal (1.0×)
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
              isBusy
                ? "bg-sky-700 hover:bg-sky-800"
                : "bg-sky-600 hover:bg-sky-700"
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
            onClick={() => void handleDownloadMp3()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {isDownloading ? "Generating MP3..." : "⬇ Download Voice MP3"}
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
              Auto-optimized for clear Khmer TTS pronunciation (phonetic plate &amp; time). Edit
              above anytime to customize.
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
    </div>
  );
}
