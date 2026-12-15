"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { montserrat } from "@/app/fonts";
import { useRouter } from "next/navigation";
import { Lock, CheckCircle2, Play, ChevronRight, ChevronLeft, X, AlertTriangle, Dumbbell, Heart, LogOut, Loader2, Info, BookOpen, PlayCircle, Settings, CheckSquare, Accessibility, Activity, RefreshCw, Layers, CalendarRange, Calendar, SkipForward } from "lucide-react";
import { useOfflineSession } from "../../lib/useOfflineSession";

import { CAMPAIGN_5_DAY, CAMPAIGN_CUSTOM, WorkoutDay, Campaign } from "../../lib/workout-data";
import { getLocalCampaign, getLocalFlexibilityCampaign } from "../../lib/get-campaign";
import { getAuthHeaders } from "../../lib/utils";
import { useHardwareBack } from "../../lib/useHardwareBack";
import CustomSplitBuilder from "../../components/CustomSplitBuilder";
import { ProgressionModal } from "../../components/ProgressionModal";
import { TrainingGuideModal } from "../../components/TrainingGuideModal";
import { InPlaceConfigModal } from "../../components/InPlaceConfigModal";
import CardioTracker from "../../components/CardioTracker";
import HabitTracker from "../../components/HabitTracker";
import { WorkoutCalendar } from "../../components/WorkoutCalendar";
import {
  clearCampaignProgress,
  isDayComplete,
  isDayRecorded,
  migrateLegacyDayRecords,
  readCampaignDay,
  todayISO,
  writeCampaignDay,
} from "../../lib/day-completion";


/**
 * Reads an `"true"`/`"false"` flag from localStorage, tolerating private mode
 * and unavailable storage.
 */
function readFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

export default function CampaignPage() {
  const { data: session, status, isOffline } = useOfflineSession();
  const [campaign, setCampaign] = useState<Campaign>(CAMPAIGN_5_DAY); // Defaulting to 5-day for prototype
  const [currentDayIndex, setCurrentDayIndex] = useState(0); // resistance cursor, 0 = Day 1
  const [flexDayIndex, setFlexDayIndex] = useState(0); // flexibility cursor, independent of resistance
  const [routineMode, setRoutineModeState] = useState<"resistance" | "cardio" | "habits" | "flexibility">("resistance");
  const [flexTier, setFlexTier] = useState<"BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "PRO">("BEGINNER");
  // Seeded from storage on the first render rather than defaulting to false and
  // correcting in an effect. Defaulting meant a configured protocol painted as
  // "Cardio Inactive" / locked flexibility until the mount effect ran, and if
  // that effect was beaten by a slow start or a process restore, the screen
  // kept saying "not configured" even though the settings were on disk.
  const [hasCardio, setHasCardio] = useState(() => readFlag("ultimatum_cardio_enabled"));
  const [hasFlex, setHasFlex] = useState(() => readFlag("ultimatum_flex_enabled"));
  
  const setRoutineMode = (mode: "resistance" | "cardio" | "habits" | "flexibility") => {
    setRoutineModeState(mode);
    sessionStorage.setItem("ultimatum_routine_mode", mode);
  };
  
  // A custom directive with no deployed split belongs in the builder from the
  // very first paint. Deciding this after `getLocalCampaign()` has run made the
  // home screen render for a frame and then swap out — the visible flash.
  const [isBuilderMode, setIsBuilderMode] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      if (localStorage.getItem("ultimatum_frequency") !== "custom") return false;
      const cached = localStorage.getItem("ultimatum_custom_campaign_cache");
      if (!cached) return true;
      const parsed = JSON.parse(cached);
      return !(parsed?.days?.length > 0);
    } catch {
      return false;
    }
  });
  const [isFetchingCustomSplit, setIsFetchingCustomSplit] = useState(false); // Only true when we explicitly need to fetch a custom split from the DB
  const [isProgressionModalOpen, setIsProgressionModalOpen] = useState(false);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [configModalMode, setConfigModalMode] = useState<"cardio" | "flexibility">("cardio");
  const [pendingDayChange, setPendingDayChange] = useState<{ index: number; day: WorkoutDay } | null>(null);
  const [cloudSyncWarning, setCloudSyncWarning] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [deckIndex, setDeckIndex] = useState(0);
  const [protocolCardIndex, setProtocolCardIndex] = useState(0);
  const [showCalendar, setShowCalendar] = useState(false);
  const router = useRouter();

  // Hardware back closes Calendar first, then returns from sub-protocols to the main deck.
  useHardwareBack(() => {
    if (showCalendar) {
      setShowCalendar(false);
      return true;
    }
    if (routineMode !== "resistance") {
      setRoutineMode("resistance");
      return true;
    }
    return false;
  });

  // Read the cloud-sync warning flag set by the auth flow (save/hydration failure).
  useEffect(() => {
    setMounted(true);
    try {
      if (sessionStorage.getItem("ultimatum_cloud_sync_warning") === "true") {
        setCloudSyncWarning(true);
      }
    } catch {}
  }, []);

  const handleRetrySync = async () => {
    setRetryingSync(true);
    try {
      const { loadUserSettingsFromCloud, saveUserSettingsToCloud } = await import("@/lib/syncService");
      // Reconcile both directions: restore anything missing from cloud, then
      // push current local data back up (idempotent upsert).
      await loadUserSettingsFromCloud();
      await saveUserSettingsToCloud();
      try { sessionStorage.removeItem("ultimatum_cloud_sync_warning"); } catch {}
      setCloudSyncWarning(false);
    } catch (err) {
      console.error("[campaign] Manual cloud sync failed:", err);
    } finally {
      setRetryingSync(false);
    }
  };

  // Opening a day makes it the day being trained, so "Up Next" follows what the
  // user is actually doing. Without this, training an out-of-order day forced
  // them to press "Mark Day Complete" on every earlier day just to advance the
  // cursor.
  const goToDay = (index: number) => {
    // Each routine mode owns its own cursor. Writing one shared index was what
    // made a completed resistance day show up as a completed flexibility day.
    if (routineMode === "flexibility") {
      if (index !== flexDayIndex) {
        setFlexDayIndex(index);
        writeCampaignDay("flexibility", index);
      }
    } else if (index !== currentDayIndex) {
      setCurrentDayIndex(index);
      writeCampaignDay("resistance", index);
    }
    router.push(`/campaign/track?day=${index}&mode=${routineMode}`);
  };

  // Tapping a day that is not "Up Next" asks before it becomes the next day.
  // Without this, browsing the split silently rewrote the recommendation.
  const openDay = (index: number) => {
    if (index === todaysIndex) {
      goToDay(index);
      return;
    }
    const day = timelineDays[index];
    if (!day) return;
    setPendingDayChange({ index, day });
  };

  // Re-render the timeline when the user comes back to the app so a day
  // completed elsewhere (tracker) is reflected without a manual reload.
  const [, setDayTick] = useState(0);
  useEffect(() => {
    const refresh = () => {
      // Protocol configuration can change while this screen is backgrounded
      // (deployed from the library, restored from cloud, or edited elsewhere),
      // so re-read the flags rather than trusting what was on screen.
      setHasCardio(readFlag("ultimatum_cardio_enabled"));
      setHasFlex(readFlag("ultimatum_flex_enabled"));
      // The tracker owns the cursor while it is open. Re-read both tracks when
      // the user comes back so the correct day is "Up Next" in this mode.
      const resistanceDay = readCampaignDay("resistance");
      if (resistanceDay !== null) setCurrentDayIndex(resistanceDay);
      const flexibilityDay = readCampaignDay("flexibility");
      if (flexibilityDay !== null) setFlexDayIndex(flexibilityDay);
      setDayTick((t) => t + 1);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Resolve campaign — pulls from cloud if this device has no local settings yet
  useEffect(() => {
    const savedFreq = localStorage.getItem("ultimatum_frequency");

    // Helper: read all local settings and apply them to state
    const applyLocalSettings = () => {
      setHasCardio(localStorage.getItem("ultimatum_cardio_enabled") === "true");
      setHasFlex(localStorage.getItem("ultimatum_flex_enabled") === "true");
      const activeCampaign = getLocalCampaign();

      const savedDay = readCampaignDay("resistance");
      if (savedDay !== null) {
        setCurrentDayIndex(savedDay);
      }
      const savedFlexDay = readCampaignDay("flexibility");
      if (savedFlexDay !== null) {
        setFlexDayIndex(savedFlexDay);
      }
      // Move pre-v2 completion records into the campaign-scoped format. The
      // legacy cursor is deliberately not migrated: it may belong to the other
      // routine mode.
      migrateLegacyDayRecords(activeCampaign);
      migrateLegacyDayRecords(getLocalFlexibilityCampaign());

      const savedFlexTier = localStorage.getItem("ultimatum_flex_tier") as "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "PRO" | null;
      if (savedFlexTier) setFlexTier(savedFlexTier);

      const savedRoutineMode = sessionStorage.getItem("ultimatum_routine_mode") as "resistance" | "cardio" | "habits" | "flexibility" | null;
      if (savedRoutineMode) setRoutineModeState(savedRoutineMode);

      return activeCampaign;
    };

    // If this device already has settings, resolve instantly (fast path)
    if (savedFreq) {
      const activeCampaign = applyLocalSettings();

      if (savedFreq !== "custom") {
        setCampaign(activeCampaign);
        return;
      }

      // Custom splits: try to load from cache synchronously first
      let hasCache = false;
      try {
        const cachedCustom = localStorage.getItem("ultimatum_custom_campaign_cache");
        if (cachedCustom) {
          const parsed = JSON.parse(cachedCustom);
          if (parsed?.days?.length > 0) {
            setCampaign(parsed as Campaign);
            setIsBuilderMode(false);
            hasCache = true;
          }
        }
      } catch {}

      if (!hasCache) {
        setIsFetchingCustomSplit(true);
      }
      return;
    }

    // NEW DEVICE: No local frequency found — pull settings from cloud first
    // This is the critical path that was missing and caused the wrong split on new devices.
    let cancelled = false;

    (async () => {
      try {
        const { loadUserSettingsFromCloud } = await import("@/lib/syncService");
        await loadUserSettingsFromCloud();
      } catch (err) {
        console.error("Failed to load settings from cloud on new device:", err);
      }

      if (cancelled) return;

      // After cloud sync, re-read localStorage (now populated) and resolve
      const restoredFreq = localStorage.getItem("ultimatum_frequency");
      const activeCampaign = applyLocalSettings();

      if (!restoredFreq || restoredFreq !== "custom") {
        setCampaign(activeCampaign);
        return;
      }

      // Custom split on a new device — the cache was just restored from cloud
      try {
        const cachedCustom = localStorage.getItem("ultimatum_custom_campaign_cache");
        if (cachedCustom) {
          const parsed = JSON.parse(cachedCustom);
          if (parsed?.days?.length > 0) {
            setCampaign(parsed as Campaign);
            setIsBuilderMode(false);
            return;
          }
        }
      } catch {}

      // Still nothing — open builder
      setCampaign(CAMPAIGN_CUSTOM);
      setIsBuilderMode(true);
      setIsFetchingCustomSplit(true);
    })();

    return () => { cancelled = true; };
  }, []); // Run once on mount

  const getFlexibilityCampaign = () => {
    return getLocalFlexibilityCampaign();
  };

  const displayCampaign = routineMode === "flexibility" ? getFlexibilityCampaign() : campaign;
  const displayCursor = routineMode === "flexibility" ? flexDayIndex : currentDayIndex;
  const displayScope = displayCampaign.id || "default";
  // Days visible for the active routine mode. Flexibility is hidden when the
  // protocol was never configured.
  const timelineDays: WorkoutDay[] =
    routineMode === "flexibility" && !hasFlex ? [] : displayCampaign.days;
  const todaysIndex =
    timelineDays.length > 0 ? Math.min(Math.max(displayCursor, 0), timelineDays.length - 1) : -1;

  // Keep the visible hero deck card aligned whenever Up Next or mode changes.
  useEffect(() => {
    if (todaysIndex >= 0) {
      setDeckIndex(todaysIndex);
    }
  }, [todaysIndex, routineMode]);
  const todaysDay = todaysIndex >= 0 ? timelineDays[todaysIndex] : null;
  const todaysComplete = mounted && todaysDay
    ? isDayComplete(todaysDay, todaysIndex, displayScope, todayISO())
    : false;
  // The block is finished only when every day has a completion record, not when
  // the cursor happens to reach the end — days can be trained in any order.
  // A deployed custom split has real days; the CAMPAIGN_CUSTOM stub has none.
  // Editing an existing split seeds the builder from it, while a first-time
  // setup starts from a blank day.
  const hasDeployedSplit = (campaign?.days?.filter((d) => d.exercises?.length).length ?? 0) > 0;
  const builderSessionKey = hasDeployedSplit ? `edit-${campaign?.id}` : "new";

  const allDaysComplete =
    mounted &&
    timelineDays.length > 0 &&
    timelineDays.every((day, index) => isDayRecorded(day, index, displayScope));

  // Separate effect for the async DB fetch (only runs for custom splits)
  useEffect(() => {
    // If offline or session timed out, bail out gracefully from DB load
    if (!isFetchingCustomSplit) return;
    if (isOffline || (status !== "loading" && !session?.user?.email)) {
      // No live session — check if we have a locally cached split before opening builder
      try {
        const cachedCustom = localStorage.getItem("ultimatum_custom_campaign_cache");
        if (cachedCustom) {
          const parsed = JSON.parse(cachedCustom);
          if (parsed?.days?.length > 0) {
            setCampaign(parsed as Campaign);
            setIsBuilderMode(false);
            setIsFetchingCustomSplit(false);
            return;
          }
        }
      } catch {}
      // No cached split either — open builder so user can set up a custom split later
      setCampaign(CAMPAIGN_CUSTOM);
      setIsBuilderMode(true);
      setIsFetchingCustomSplit(false);
      return;
    }
    if (status === "loading") return; // Still waiting, hook will timeout if needed

    async function loadCustomSplit() {
      try {
        const syncUrl = typeof window !== "undefined" && window.location.hostname === "localhost"
          ? "/api/sync"
          : "https://www.ultimatum.website/api/sync";

        let customSplitFound = false;

        // 1. Try direct Firestore cloud sync first
        try {
          const { loadUserSettingsFromCloud } = await import("@/lib/syncService");
          await loadUserSettingsFromCloud();
          const cachedCustom = localStorage.getItem("ultimatum_custom_campaign_cache");
          if (cachedCustom) {
            const parsed = JSON.parse(cachedCustom);
            if (parsed?.days?.length > 0) {
              setCampaign(parsed as Campaign);
              setIsBuilderMode(false);
              customSplitFound = true;
            }
          }
        } catch {
          // Bypassed if unauthenticated or offline
        }

        // 2. If not found in direct Firestore, query sync endpoint
        if (!customSplitFound) {
          try {
            const res = await fetch(syncUrl, {
              headers: getAuthHeaders(),
            });
            
            if (res.ok) {
              const { data } = await res.json();
              if (data?.ultimatum_custom_campaign_cache) {
                localStorage.setItem("ultimatum_custom_campaign_cache", data.ultimatum_custom_campaign_cache);
                setCampaign(JSON.parse(data.ultimatum_custom_campaign_cache) as Campaign);
                setIsBuilderMode(false);
                customSplitFound = true;
              }
            }
          } catch {
            // Gracefully catch network or CORS error
          }
        }

        // 3. Fallback to local cache before opening builder
        if (!customSplitFound) {
          try {
            const cachedCustom = localStorage.getItem("ultimatum_custom_campaign_cache");
            if (cachedCustom) {
              const parsed = JSON.parse(cachedCustom);
              if (parsed?.days?.length > 0) {
                setCampaign(parsed as Campaign);
                setIsBuilderMode(false);
                return;
              }
            }
          } catch {}
          setCampaign(CAMPAIGN_CUSTOM);
          setIsBuilderMode(true);
        }
      } catch (err) {
        console.warn("Could not load custom split, falling back to local:", err);
        try {
          const cachedCustom = localStorage.getItem("ultimatum_custom_campaign_cache");
          if (cachedCustom) {
            const parsed = JSON.parse(cachedCustom);
            if (parsed?.days?.length > 0) {
              setCampaign(parsed as Campaign);
              setIsBuilderMode(false);
              return;
            }
          }
        } catch {}
        setCampaign(CAMPAIGN_CUSTOM);
        setIsBuilderMode(true);
      } finally {
        setIsFetchingCustomSplit(false);
      }
    }

    loadCustomSplit();
  }, [isFetchingCustomSplit, session, status, isOffline]);

  // Mission completion is now handled in the tracking page, so we don't need completeMission here anymore.


  const handleResetWeek = () => {
    clearCampaignProgress(displayCampaign);
    if (routineMode === "flexibility") {
      setFlexDayIndex(0);
      writeCampaignDay("flexibility", 0);
    } else {
      setCurrentDayIndex(0);
      writeCampaignDay("resistance", 0);
    }
    setDeckIndex(0);
    setDayTick((t) => t + 1);
  };

  const handleSkipToday = () => {
    if (timelineDays.length <= 1) return;
    const nextIdx = (todaysIndex + 1) % timelineDays.length;
    if (routineMode === "flexibility") {
      setFlexDayIndex(nextIdx);
      writeCampaignDay("flexibility", nextIdx);
    } else {
      setCurrentDayIndex(nextIdx);
      writeCampaignDay("resistance", nextIdx);
    }
    setDeckIndex(nextIdx);
  };

  const handleCustomDeploy = (deployedCampaign: Campaign) => {
    // The just-deployed split MUST win. "ultimatum_campaign_override" holds a
    // snapshot of a previous split's days and takes priority over everything in
    // getLocalCampaign(), so leaving it in place made the routine screen show
    // the new split while /campaign/track silently loaded the old one (e.g.
    // tapping "Full Body 1" opened "Push Day"). Clear it on every deploy.
    try {
      localStorage.removeItem("ultimatum_campaign_override");
    } catch {
      // localStorage unavailable — the in-memory campaign below still applies.
    }
    clearCampaignProgress(deployedCampaign);
    setCampaign(deployedCampaign);
    setIsBuilderMode(false);
    setCurrentDayIndex(0);
    writeCampaignDay("resistance", 0);
    setDeckIndex(0);
    setDayTick((t) => t + 1);
  };

  // Only block render for custom split DB fetches — auth loading is handled gracefully

const EmptyProtocolState = ({ title, description, onConfigure }: { title: string, description: string, onConfigure: () => void }) => (
  <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
    <div className="w-16 h-16 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center mb-6">
      <Lock className="text-neutral-500" size={24} />
    </div>
    <h3 className="text-xl font-black uppercase tracking-widest text-white mb-2">{title}</h3>
    <p className="text-sm text-neutral-400 max-w-md mx-auto mb-8 leading-relaxed">
      {description}
    </p>
    <button 
      onClick={onConfigure}
      className="px-8 py-3 bg-white text-black font-black uppercase tracking-widest text-xs rounded-full hover:scale-105 transition-transform shadow-sm"
    >
      Configure Protocol
    </button>
  </div>
);

  // Hold the loading screen while a custom split is being resolved AND while the
  // builder is about to take over. Releasing it one render early showed the home
  // screen for a frame before the builder replaced it (the flash).
  if (
    isFetchingCustomSplit &&
    (isBuilderMode || (campaign?.id === "custom-code-split" && (!campaign.days || campaign.days.length === 0)))
  ) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center text-white">
        <Loader2 className="animate-spin text-white opacity-50" size={32} />
      </div>
    );
  }

  return (
    <main className={`relative min-h-screen w-full bg-black text-white pt-6 pb-28 md:py-16 px-4 md:px-8 overflow-x-hidden ${montserrat.className}`}>
      
      {/* Cinematic Background */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <motion.img 
          key={routineMode}
          initial={{ opacity: 0.38 }}
          animate={{ opacity: 0.38 }}
          transition={{ duration: 0 }}
          src={routineMode === "cardio" ? "/new%20images/cardio2.jpg" : routineMode === "habits" ? "/NEWCOVERS/habits-bg-v2.png" : routineMode === "flexibility" ? "/leopard5343.jpg" : "/new%20images/routinemain.jpg"} 
          className="w-full h-full object-cover object-[center_65%] grayscale-[55%] blur-[1px] scale-[1.03]"
          style={{ transform: "translateZ(0)" }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-black/25 to-black/88" />
        <div
          className="absolute inset-0"
          style={{
            background: "radial-gradient(ellipse at center, transparent 35%, rgba(0, 0, 0, 0.65) 100%)",
          }}
        />
      </div>

      <div className="max-w-4xl mx-auto flex flex-col relative z-10">

        {/* Cloud sync warning banner — shown when the auth flow failed to save/restore to Firestore */}
        {cloudSyncWarning && (
          <div className="mb-4 w-full flex items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3">
            <div className="flex items-center gap-2 text-amber-300 text-xs md:text-sm font-medium">
              <AlertTriangle size={16} className="shrink-0" />
              <span>Your protocol could not be synced to the cloud. Retry to prevent data loss on reinstall.</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleRetrySync}
                disabled={retryingSync}
                className="px-3 py-1.5 bg-amber-500 text-black text-[11px] font-black uppercase tracking-wider rounded-full hover:bg-amber-400 transition-colors disabled:opacity-50"
              >
                {retryingSync ? "Syncing..." : "Retry"}
              </button>
              <button
                onClick={() => setCloudSyncWarning(false)}
                className="text-amber-300/60 hover:text-amber-300 transition-colors"
                aria-label="Dismiss"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Top Navigation / Action Bar — the builder has its own header. */}
        <div className={`w-full justify-between items-center gap-4 mb-1 relative ${isBuilderMode ? "hidden" : "flex"}`}>
          <div className="flex-1 flex items-center">
            {routineMode !== "resistance" && (
              <button
                onClick={() => setRoutineMode("resistance")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.08] border border-white/15 text-[11px] font-medium tracking-wide text-white/85 hover:bg-white/15 hover:text-white transition-colors"
              >
                <ChevronLeft size={15} />
                <span>Back</span>
              </button>
            )}
          </div>
          
          <div className="relative">
            {!isBuilderMode && (
              <button
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className="w-10 h-10 bg-neutral-950/80 backdrop-blur border border-neutral-800/80 rounded-full flex items-center justify-center text-neutral-400 hover:text-white hover:border-white/30 transition-all duration-300 shadow-[0_4px_20px_rgba(0,0,0,0.195)]"
              >
                <Settings size={18} className={isMenuOpen ? "rotate-90 transition-transform" : "transition-transform"} />
              </button>
            )}

            <AnimatePresence>
              {isMenuOpen && !isBuilderMode && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -10 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-0 top-12 w-48 bg-[#111] border border-neutral-800 rounded-xl overflow-hidden shadow-2xl z-50 flex flex-col"
                >
                  <button
                    onClick={() => { setIsGuideModalOpen(true); setIsMenuOpen(false); }}
                    className="flex items-center gap-3 px-4 py-3 text-left text-xs font-bold uppercase tracking-widest text-neutral-400 hover:text-white hover:bg-neutral-900 transition-colors border-b border-neutral-800"
                  >
                    <Info size={14} />
                    <span>Guide</span>
                  </button>

                  <button
                    onClick={() => { setIsMenuOpen(false); router.push("/splits"); }}
                    className="flex items-center gap-3 px-4 py-3 text-left text-xs font-bold uppercase tracking-widest text-neutral-400 hover:text-white hover:bg-neutral-900 transition-colors border-b border-neutral-800"
                  >
                    <Layers size={14} />
                    <span>Split Library</span>
                  </button>
                  
                  {campaign?.id === "custom-code-split" && (
                    <button
                      onClick={() => { setIsBuilderMode(true); setIsMenuOpen(false); }}
                      className="flex items-center gap-3 px-4 py-3 text-left text-xs font-bold uppercase tracking-widest text-neutral-400 hover:text-white hover:bg-neutral-900 transition-colors"
                    >
                      <Settings size={14} />
                      <span>Edit Split</span>
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {isBuilderMode ? (
          <CustomSplitBuilder 
            key={builderSessionKey}
            onDeploy={handleCustomDeploy} 
            onCancel={hasDeployedSplit ? () => setIsBuilderMode(false) : undefined}
            initialCampaign={hasDeployedSplit && campaign?.id === "custom-code-split" ? campaign : undefined} 
          />
        ) : (
          <>
            {/* Minimal Top Header */}
            <div className="mb-6 text-center flex flex-col items-center gap-1.5">
              <h1 className="text-xl md:text-2xl font-medium tracking-tight text-white">
                {routineMode === "resistance"
                  ? "Today"
                  : routineMode === "cardio"
                  ? "Cardio"
                  : routineMode === "flexibility"
                  ? "Flexibility"
                  : "Daily"}
              </h1>
              {routineMode === "resistance" && (
                <div className="text-[11px] font-medium text-white/45" suppressHydrationWarning>
                  {mounted && campaign?.id === "custom-code-split"
                    ? "Custom Split"
                    : displayCampaign.title.match(/\(([^)]+)\)/)
                    ? displayCampaign.title.match(/\(([^)]+)\)/)?.[1]
                    : displayCampaign.title.includes(":")
                    ? displayCampaign.title.split(":")[1].trim()
                    : displayCampaign.title}
                </div>
              )}
            </div>

        {/* Content based on Mode */}
        {routineMode === "habits" ? (
          <HabitTracker />
        ) : routineMode === "cardio" ? (
          hasCardio ? <CardioTracker /> : <EmptyProtocolState title="Cardio Inactive" description="You did not configure a cardiovascular protocol during setup. Reconfigure your directive to unlock this." onConfigure={() => { setConfigModalMode("cardio"); setIsConfigModalOpen(true); }} />
        ) : (
          <>
            {routineMode === "flexibility" && (
              hasFlex ? (
                <div className="flex justify-center md:justify-start gap-4 mb-6 ml-4 md:ml-8">
                  {["BEGINNER", "INTERMEDIATE", "ADVANCED", "PRO"].map((tier) => (
                    <button
                      key={tier}
                      onClick={() => {
                        setFlexTier(tier as any);
                        localStorage.setItem("ultimatum_flex_tier", tier);
                      }}
                      className={`px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all duration-300 ${
                        flexTier === tier
                          ? "bg-white text-black shadow-sm"
                          : "bg-neutral-900 border border-neutral-800 text-neutral-500 hover:text-white"
                      }`}
                    >
                      {tier}
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyProtocolState title="Flexibility Inactive" description="You did not configure a flexibility protocol during setup. Reconfigure your directive to unlock this." onConfigure={() => { setConfigModalMode("flexibility"); setIsConfigModalOpen(true); }} />
              )
            )}
            {/* HERO STACKED SWIPEABLE WORKOUT DECK */}
            {timelineDays.length > 0 && (() => {
              const safeIdx = Math.min(Math.max(deckIndex, 0), timelineDays.length - 1);
              const activeDay = timelineDays[safeIdx];
              const isUpNext = safeIdx === todaysIndex;
              const isDoneToday = mounted && isDayComplete(activeDay, safeIdx, displayScope, todayISO());
              const completedCount = mounted
                ? timelineDays.filter((d, i) => isDayComplete(d, i, displayScope, todayISO())).length
                : 0;
              const workingSets = activeDay.exercises.reduce((sum, ex) => sum + ex.sets, 0);
              const protocols = [
                {
                  id: "cardio" as const,
                  title: "Cardio",
                  subtitle: mounted && hasCardio ? "Zone 2 & HIIT" : "Tap to setup",
                  icon: Heart,
                },
                {
                  id: "habits" as const,
                  title: "Daily",
                  subtitle: "Habits & Protocol",
                  icon: CheckSquare,
                },
                {
                  id: "flexibility" as const,
                  title: "Flexibility",
                  subtitle: mounted && hasFlex ? flexTier : "Tap to setup",
                  icon: Accessibility,
                },
              ];
              const activeProto = protocols[protocolCardIndex];
              const ProtoIcon = activeProto.icon;

              const goPrevDay = () => {
                setDeckIndex((prev) => (prev - 1 + timelineDays.length) % timelineDays.length);
              };
              const goNextDay = () => {
                setDeckIndex((prev) => (prev + 1) % timelineDays.length);
              };

              return (
                <div className="max-w-[316px] mx-auto w-full px-1 pt-1 pb-6 relative z-10 flex flex-col items-center">
                  {/* Stacked Deck Container */}
                  <div className="relative w-full mt-5">
                    {timelineDays.length > 2 && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-8 -top-5 h-20 rounded-[3rem] border border-white/[0.04] bg-[#0a0a0a] pointer-events-none"
                      />
                    )}
                    {timelineDays.length > 1 && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-4 -top-2.5 h-20 rounded-[3rem] border border-white/[0.06] bg-[#101010] pointer-events-none"
                      />
                    )}

                    {/* Active Swipeable Hero Card */}
                    <motion.div
                      key={`deck-${activeDay.id}-${safeIdx}`}
                      drag={timelineDays.length > 1 ? "x" : false}
                      dragConstraints={{ left: 0, right: 0 }}
                      dragElastic={0.18}
                      onDragEnd={(_, info) => {
                        if (info.offset.x < -45 || info.velocity.x < -300) {
                          goNextDay();
                        } else if (info.offset.x > 45 || info.velocity.x > 300) {
                          goPrevDay();
                        }
                      }}
                      initial={{ opacity: 0.9, scale: 0.985 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.18 }}
                      className="relative w-full min-h-[296px] flex flex-col justify-between overflow-hidden rounded-[3rem] p-6 select-none cursor-grab active:cursor-grabbing"
                      style={{
                        background: [
                          "radial-gradient(78% 60% at 24% 18%, rgba(4, 6, 10, 0.98) 0%, rgba(4, 6, 10, 0.78) 38%, rgba(4, 6, 10, 0.25) 68%, transparent 100%)",
                          "radial-gradient(65% 74% at 96% 24%, rgba(125, 211, 252, 0.65) 0%, rgba(56, 189, 248, 0.3) 48%, transparent 85%)",
                          "radial-gradient(90% 70% at 10% 62%, rgba(56, 189, 248, 0.68) 0%, rgba(14, 165, 233, 0.28) 52%, transparent 88%)",
                          "radial-gradient(120% 76% at 52% 98%, rgba(224, 242, 254, 0.95) 0%, rgba(186, 230, 253, 0.86) 38%, rgba(125, 211, 252, 0.6) 70%, rgba(14, 165, 233, 0.22) 90%, transparent 100%)",
                          "#060911",
                        ].join(", "),
                        boxShadow:
                          "inset 0 1px 1px rgba(255, 255, 255, 0.16), inset 0 0 22px rgba(224, 242, 254, 0.14), 0 18px 50px rgba(125, 211, 252, 0.26), 0 28px 60px rgba(0, 0, 0, 0.85)",
                      }}
                    >
                      {/* Subtle Aura Micro-Grain */}
                      <svg
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.045] mix-blend-overlay"
                      >
                        <filter id="split-aura-grain">
                          <feTurbulence
                            type="fractalNoise"
                            baseFrequency="0.85"
                            numOctaves="3"
                            stitchTiles="stitch"
                          />
                        </filter>
                        <rect width="100%" height="100%" filter="url(#split-aura-grain)" />
                      </svg>
                      {/* Top Row */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-white/75">
                          Day {activeDay.dayNumber} ·{" "}
                          <span className={isDoneToday ? "text-emerald-400" : isUpNext ? "text-white" : "text-white/60"}>
                            {isDoneToday ? "Completed" : isUpNext ? "Up Next" : "Split Preview"}
                          </span>
                        </span>

                        {isUpNext && timelineDays.length > 1 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSkipToday();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/12 text-[11px] font-medium text-white/80 hover:text-white hover:bg-white/20 transition-colors"
                          >
                            <span>Skip</span>
                            <SkipForward size={11} />
                          </button>
                        ) : (
                          timelineDays.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeckIndex(todaysIndex >= 0 ? todaysIndex : 0);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-medium text-white/75 hover:text-white transition-colors"
                            >
                              Up Next
                            </button>
                          )
                        )}
                      </div>

                      {/* Center Title */}
                      <div className="relative z-10 my-auto py-4">
                        <h2
                          className="text-[30px] leading-[1.12] font-normal tracking-[-0.03em] text-white"
                          style={{ textShadow: "0 2px 16px rgba(6, 12, 24, 0.45)" }}
                        >
                          {activeDay.title === activeDay.title.toUpperCase()
                            ? activeDay.title.replace(/\b\w+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
                            : activeDay.title}
                        </h2>
                        <p
                          className="text-xs font-normal tracking-[-0.01em] text-white/85 mt-2"
                          style={{ textShadow: "0 1px 10px rgba(6, 12, 24, 0.4)" }}
                        >
                          {activeDay.isRestDay ? "CNS Recovery · Active Rest" : `${workingSets} working sets`}
                        </p>
                      </div>

                      {/* Centered CTA Pill */}
                      <div className="relative z-10 flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => openDay(safeIdx)}
                          className="px-7 py-3 rounded-full bg-white text-black text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(15,23,42,0.32)] hover:bg-neutral-100 active:scale-[0.98] transition-all"
                          suppressHydrationWarning
                        >
                          <Play size={14} fill="currentColor" />
                          <span>
                            {isDoneToday
                              ? "Train Again"
                              : isUpNext
                              ? "Get Started"
                              : "Do This Today"}
                          </span>
                        </button>
                      </div>
                    </motion.div>
                  </div>

                  {/* Pagination Dots below Hero Deck */}
                  {timelineDays.length > 1 && (
                    <div className="flex items-center justify-center gap-1.5 mt-4">
                      {timelineDays.map((d, i) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setDeckIndex(i)}
                          aria-label={`View Day ${d.dayNumber}`}
                          className={`h-1.5 rounded-full transition-all duration-200 ${
                            i === safeIdx
                              ? "w-5 bg-white"
                              : i === todaysIndex
                              ? "w-1.5 bg-white/65"
                              : "w-1.5 bg-white/25 hover:bg-white/45"
                          }`}
                        />
                      ))}
                    </div>
                  )}

                  {/* BOTTOM TWO SQUIRCLE CARDS */}
                  <div className="grid grid-cols-2 gap-3 w-full mt-3">
                    {/* Bottom-Left: Swipeable Protocol Squircle (Cardio -> Daily -> Flexibility) */}
                    <motion.div
                      drag="x"
                      dragConstraints={{ left: 0, right: 0 }}
                      dragElastic={0.2}
                      onDragEnd={(_, info) => {
                        if (info.offset.x < -30 || info.velocity.x < -250) {
                          setProtocolCardIndex((prev) => (prev + 1) % protocols.length);
                        } else if (info.offset.x > 30 || info.velocity.x > 250) {
                          setProtocolCardIndex((prev) => (prev - 1 + protocols.length) % protocols.length);
                        }
                      }}
                      onClick={() => setRoutineMode(activeProto.id)}
                      className="relative overflow-hidden rounded-[2.6rem] p-4 flex flex-col items-center justify-between text-center min-h-[158px] cursor-pointer active:scale-[0.98] transition-all select-none"
                      style={{
                        background:
                          activeProto.id === "cardio"
                            ? [
                                "radial-gradient(85% 65% at 24% 18%, rgba(8, 8, 10, 0.98) 0%, rgba(8, 8, 10, 0.72) 45%, transparent 100%)",
                                "radial-gradient(120% 78% at 52% 102%, rgba(251, 113, 133, 0.42) 0%, rgba(225, 29, 72, 0.28) 42%, rgba(159, 18, 57, 0.12) 72%, transparent 100%)",
                                "radial-gradient(65% 75% at 96% 28%, rgba(244, 63, 94, 0.22) 0%, transparent 80%)",
                                "#09090b",
                              ].join(", ")
                            : activeProto.id === "daily"
                            ? [
                                "radial-gradient(85% 65% at 24% 18%, rgba(8, 10, 10, 0.98) 0%, rgba(8, 10, 10, 0.72) 45%, transparent 100%)",
                                "radial-gradient(120% 78% at 52% 102%, rgba(167, 243, 208, 0.34) 0%, rgba(52, 211, 153, 0.22) 44%, transparent 85%)",
                                "#090b0a",
                              ].join(", ")
                            : [
                                "radial-gradient(85% 65% at 24% 18%, rgba(10, 9, 7, 0.98) 0%, rgba(10, 9, 7, 0.72) 45%, transparent 100%)",
                                "radial-gradient(120% 78% at 52% 102%, rgba(253, 224, 71, 0.32) 0%, rgba(245, 158, 11, 0.24) 44%, rgba(180, 83, 9, 0.1) 74%, transparent 100%)",
                                "#0b0a08",
                              ].join(", "),
                        boxShadow:
                          activeProto.id === "cardio"
                            ? "inset 0 1px 1px rgba(255, 255, 255, 0.14), inset 0 0 18px rgba(251, 113, 133, 0.1), 0 14px 36px rgba(225, 29, 72, 0.14), 0 20px 44px rgba(0, 0, 0, 0.8)"
                            : "inset 0 1px 1px rgba(255, 255, 255, 0.14), inset 0 0 18px rgba(255, 255, 255, 0.06), 0 20px 44px rgba(0, 0, 0, 0.8)",
                      }}
                    >
                      <svg
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.045] mix-blend-overlay"
                      >
                        <rect width="100%" height="100%" filter="url(#split-aura-grain)" />
                      </svg>
                      <span className="text-xs font-medium text-white/80">
                        {activeProto.title}
                      </span>

                      <div className="my-auto flex flex-col items-center gap-1">
                        <ProtoIcon
                          size={22}
                          className={`mb-0.5 ${
                            activeProto.id === "cardio"
                              ? "text-[#E11D48] drop-shadow-[0_0_10px_rgba(225,29,72,0.45)]"
                              : "text-white/90"
                          }`}
                        />
                        <div className="text-xs font-medium text-white/80">
                          {activeProto.subtitle}
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-center gap-1.5 pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {protocols.map((p, idx) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setProtocolCardIndex(idx)}
                            aria-label={`Preview ${p.title} protocol`}
                            className={`h-1.5 rounded-full transition-all ${
                              idx === protocolCardIndex ? "w-4 bg-white" : "w-1.5 bg-white/35"
                            }`}
                          />
                        ))}
                      </div>
                    </motion.div>

                    {/* Bottom-Right: Calendar & Weekly Progress Squircle */}
                    <button
                      type="button"
                      onClick={() => setShowCalendar(true)}
                      className="relative overflow-hidden rounded-[2.6rem] p-4 flex flex-col items-center justify-between text-center min-h-[158px] cursor-pointer active:scale-[0.98] transition-all"
                      style={{
                        background: [
                          "radial-gradient(85% 65% at 24% 18%, rgba(8, 8, 9, 0.98) 0%, rgba(8, 8, 9, 0.72) 45%, transparent 100%)",
                          "radial-gradient(65% 75% at 96% 28%, rgba(234, 228, 211, 0.16) 0%, transparent 80%)",
                          "radial-gradient(120% 78% at 52% 102%, rgba(242, 236, 225, 0.36) 0%, rgba(234, 228, 211, 0.2) 44%, rgba(214, 205, 184, 0.08) 74%, transparent 100%)",
                          "#09090a",
                        ].join(", "),
                        boxShadow:
                          "inset 0 1px 1px rgba(255, 255, 255, 0.14), inset 0 0 18px rgba(234, 228, 211, 0.09), 0 14px 36px rgba(234, 228, 211, 0.08), 0 20px 44px rgba(0, 0, 0, 0.8)",
                      }}
                    >
                      <svg
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.045] mix-blend-overlay"
                      >
                        <rect width="100%" height="100%" filter="url(#split-aura-grain)" />
                      </svg>
                      <span className="text-xs font-medium text-white/80">
                        Calendar
                      </span>

                      <div className="my-auto flex flex-col items-center gap-1">
                        <div className="text-4xl font-normal text-[#EAE4D3] leading-none" suppressHydrationWarning>
                          {completedCount}
                          <span className="text-lg text-[#52525B]">/{timelineDays.length}</span>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-white/55">
                        <Calendar size={12} className="text-[#EAE4D3]" />
                        <span>View Log</span>
                      </span>
                    </button>
                  </div>

                  {allDaysComplete && (
                    <button
                      type="button"
                      onClick={handleResetWeek}
                      className="mt-4 px-7 py-3 rounded-full bg-white text-black text-xs font-bold uppercase tracking-[0.18em] hover:bg-white/90 transition-all shadow-sm"
                    >
                      Deploy Next Week
                    </button>
                  )}
                </div>
              );
            })()}

          </>
        )}
          </>
        )}

      </div>

      <ProgressionModal 
        isOpen={isProgressionModalOpen} 
        onClose={() => setIsProgressionModalOpen(false)} 
      />

      <TrainingGuideModal
        isOpen={isGuideModalOpen}
        onClose={() => setIsGuideModalOpen(false)}
        mode={routineMode}
      />

      {/* Confirm before a browsed day replaces "Up Next" */}
      <AnimatePresence>
        {pendingDayChange && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPendingDayChange(null)}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.18 }}
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-sm rounded-2xl border border-neutral-800 bg-neutral-950 p-6"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="w-9 h-9 rounded-full bg-white/5 border border-neutral-800 flex items-center justify-center">
                  <CalendarRange size={16} className="text-neutral-300" />
                </div>
                <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-neutral-600">
                  Day {pendingDayChange.day.dayNumber}
                </span>
              </div>

              <h2 className="text-base font-black uppercase tracking-wider text-white mb-2">
                Train {pendingDayChange.day.title} today?
              </h2>
              <p className="text-xs text-neutral-400 leading-relaxed mb-6">
                Right now <span className="text-neutral-200 font-semibold">{todaysDay?.title ?? "the current day"}</span> is up next.
                Choosing this session moves your plan onto Day {pendingDayChange.day.dayNumber}.
              </p>

              <div className="flex gap-2.5">
                <button
                  onClick={() => setPendingDayChange(null)}
                  className="flex-1 py-3 rounded-xl border border-neutral-800 text-[10px] font-black uppercase tracking-[0.18em] text-neutral-400 hover:text-white hover:border-neutral-600 transition-colors"
                >
                  Not now
                </button>
                <button
                  onClick={() => {
                    const { index } = pendingDayChange;
                    setPendingDayChange(null);
                    goToDay(index);
                  }}
                  className="flex-1 py-3 rounded-xl bg-white text-black text-[10px] font-black uppercase tracking-[0.18em] hover:bg-neutral-200 transition-colors"
                >
                  Yes, train it
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <InPlaceConfigModal
        isOpen={isConfigModalOpen}
        onClose={() => setIsConfigModalOpen(false)}
        mode={configModalMode}
        onConfigured={() => {
          if (configModalMode === "cardio") {
            setHasCardio(true);
          } else {
            setHasFlex(true);
            const savedFlexTier = localStorage.getItem("ultimatum_flex_tier") as "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "PRO" | null;
            if (savedFlexTier) setFlexTier(savedFlexTier);
          }
        }}
      />

      {/* Full Screen Calendar Overlay */}
      <AnimatePresence>
        {showCalendar && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="fixed inset-0 z-[100] bg-tracker-bg overflow-hidden"
          >
            <WorkoutCalendar onClose={() => setShowCalendar(false)} />
          </motion.div>
        )}
      </AnimatePresence>

    </main>
  );
}
