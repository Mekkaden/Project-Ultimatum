import React, { useMemo, useState } from "react";
import { Muscle, MUSCLE_WEEKLY_TARGETS, volumeZone, VolumeZone } from "@/lib/muscleMapping";
import Model from "react-body-highlighter";

interface BodyHeatmapProps {
  volumeData: Record<Muscle, number>;
}

// Each app muscle maps to exactly one region on the model, so two heads of the
// same muscle (front/side delts) are not painted on top of each other.
const APP_TO_MODEL: Record<Muscle, string> = {
  chest: "chest",
  "front-delts": "front-deltoids",
  "side-delts": "obliques",
  "rear-delts": "back-deltoids",
  lats: "upper-back",
  traps: "trapezius",
  "lower-back": "lower-back",
  abs: "abs",
  biceps: "biceps",
  triceps: "triceps",
  forearms: "forearm",
  quads: "quadriceps",
  hamstrings: "hamstring",
  glutes: "gluteal",
  calves: "calves",
};

const ZONE_COLOR: Record<VolumeZone, string> = {
  untrained: "#1C1F26",
  under: "#3B82F6",
  optimal: "#10B981",
  over: "#FF003C",
};

const MODEL_TO_APP: Record<string, Muscle> = Object.fromEntries(
  (Object.entries(APP_TO_MODEL) as [Muscle, string][]).map(([app, model]) => [model, app]),
);

const MUSCLES = Object.keys(APP_TO_MODEL) as Muscle[];

const formatMuscle = (muscle: string) => muscle.replace(/-/g, " ");

export default function BodyHeatmap({ volumeData }: BodyHeatmapProps) {
  const [view, setView] = useState<"front" | "back">("front");
  const [pinned, setPinned] = useState<string | null>(null);

  // The highlight colour is chosen per muscle from its own weekly target, not
  // from a global set count, so "green" always means "inside the effective
  // range" for that muscle.
  const colors = useMemo(() => {
    const palette: string[] = [];
    for (const muscle of MUSCLES) {
      const zone = volumeZone(volumeData[muscle] ?? 0, muscle);
      // Six identical entries per muscle keep the count in range while making
      // the zone readable in the legend.
      for (let i = 0; i < 6; i++) palette.push(ZONE_COLOR[zone]);
    }
    return palette;
  }, [volumeData]);

  const data = useMemo(() => {
    return MUSCLES.map((muscle, index) => {
      const sets = volumeData[muscle] ?? 0;
      return {
        name: muscle,
        muscles: [APP_TO_MODEL[muscle]] as any[],
        // react-body-highlighter indexes its palette by muscle order; pass the
        // muscle's own palette block so the colour matches its zone.
        frequency: index * 6 + 1,
        sets,
        _sets: sets,
      };
    });
  }, [volumeData]);

  const summary = useMemo(() => {
    return MUSCLES.map((muscle) => {
      const sets = volumeData[muscle] ?? 0;
      return { muscle, sets, zone: volumeZone(sets, muscle), ...MUSCLE_WEEKLY_TARGETS[muscle] };
    }).sort((a, b) => b.sets - a.sets);
  }, [volumeData]);

  const hasData = summary.some((m) => m.sets > 0);

  return (
    <div
      className="flex flex-col items-center rounded-[32px] p-6 relative overflow-hidden"
      style={{
        background: [
          "radial-gradient(85% 60% at 50% 42%, rgba(20, 184, 166, 0.14) 0%, rgba(13, 148, 136, 0.05) 48%, transparent 78%)",
          "radial-gradient(115% 70% at 50% 106%, rgba(45, 212, 191, 0.18) 0%, rgba(15, 118, 110, 0.07) 44%, transparent 78%)",
          "radial-gradient(70% 55% at 20% 15%, rgba(6, 10, 12, 0.96) 0%, transparent 75%)",
          "#070a0c",
        ].join(", "),
        boxShadow:
          "inset 0 1px 1px rgba(255, 255, 255, 0.1), inset 0 0 24px rgba(45, 212, 191, 0.05), 0 24px 54px rgba(0, 0, 0, 0.85)",
      }}
    >
      {/* Subtle Micro-Grain */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.035] mix-blend-overlay"
      >
        <filter id="heatmap-aura-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" />
        </filter>
        <rect width="100%" height="100%" filter="url(#heatmap-aura-grain)" />
      </svg>

      {/* Top Controls & Legend */}
      <div className="w-full flex flex-col items-center gap-4 mb-5 z-10">
        <div className="inline-flex bg-white/[0.06] p-1 rounded-full">
          <button
            onClick={() => setView("front")}
            className={`px-5 py-1.5 rounded-full text-xs font-medium transition-all ${
              view === "front" ? "bg-white text-[#070a0c] shadow-sm" : "text-white/50 hover:text-white"
            }`}
          >
            Front
          </button>
          <button
            onClick={() => setView("back")}
            className={`px-5 py-1.5 rounded-full text-xs font-medium transition-all ${
              view === "back" ? "bg-white text-[#070a0c] shadow-sm" : "text-white/50 hover:text-white"
            }`}
          >
            Back
          </button>
        </div>

        {/* Zone legend, matching the colours actually used on the body */}
        <div className="inline-flex items-center justify-center gap-4 sm:gap-5 px-4 py-1.5 rounded-full bg-white/[0.04]">
          {(["under", "optimal", "over"] as VolumeZone[]).map((zone) => {
            const config = {
              under: {
                label: "Below MEV",
                gradient: "radial-gradient(circle at 35% 35%, #93c5fd, #3b82f6 60%, #1d4ed8 100%)",
                shadow: "0 0 8px rgba(59,130,246,0.4)",
              },
              optimal: {
                label: "Effective",
                gradient: "radial-gradient(circle at 35% 35%, #6ee7b7, #10b981 60%, #047857 100%)",
                shadow: "0 0 8px rgba(16,185,129,0.4)",
              },
              over: {
                label: "Above MRV",
                gradient: "radial-gradient(circle at 35% 35%, #fda4af, #f43f5e 60%, #be123c 100%)",
                shadow: "0 0 8px rgba(244,63,94,0.4)",
              },
            }[zone];

            return (
              <div key={zone} className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    background: config.gradient,
                    boxShadow: config.shadow,
                  }}
                />
                <span className="text-[11px] font-medium text-white/65 tracking-normal">
                  {config.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="relative w-[290px] h-[430px] flex items-center justify-center z-10">
        <div
          className="absolute inset-8 rounded-full pointer-events-none blur-[65px]"
          style={{ background: "radial-gradient(circle, rgba(45, 212, 191, 0.16) 0%, transparent 72%)" }}
        />

        {pinned && (
          <div className="absolute -top-2 left-1/2 -translate-x-1/2 bg-[#0b1012]/90 backdrop-blur-md px-4 py-1.5 rounded-full text-white text-xs font-medium pointer-events-none z-20 border border-teal-400/20 shadow-[0_8px_24px_rgba(0,0,0,0.6)] whitespace-nowrap">
            {pinned}
          </div>
        )}

        <style>{`
          .rbh polygon, .rbh path {
            transition: all 0.3s ease-in-out;
            stroke: #121212;
            stroke-width: 1px;
            stroke-linejoin: round;
            stroke-linecap: round;
          }
          .rbh polygon:hover, .rbh path:hover {
            opacity: 0.9;
            cursor: pointer;
            stroke: rgba(255,255,255,0.4);
            stroke-width: 1.5px;
          }
        `}</style>

        <Model
          data={data as any}
          style={{ width: "100%", height: "100%", filter: "drop-shadow(0 15px 35px rgba(0,0,0,0.9))" }}
          svgStyle={{ overflow: "visible" }}
          type={view === "front" ? "anterior" : "posterior"}
          highlightedColors={colors}
          bodyColor="#282D38"
          onClick={(stats: any) => {
            const muscle = MODEL_TO_APP[stats.muscle];
            if (!muscle) return;
            const sets = volumeData[muscle] ?? 0;
            const target = MUSCLE_WEEKLY_TARGETS[muscle];
            setPinned(`${formatMuscle(muscle)}: ${sets} sets (target ${target.mev}-${target.mrv})`);
            setTimeout(() => setPinned(null), 3000);
          }}
        />
      </div>

      {/* Per-muscle readout: sets vs the muscle's own target */}
      <div className="w-full mt-6 z-10">
        {hasData ? (
          <div className="flex flex-col gap-2 bg-white/[0.03] rounded-2xl p-4">
            {summary.map(({ muscle, sets, zone, mev, mrv }) => (
              <div key={muscle} className="flex items-center gap-3">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ZONE_COLOR[zone] }} />
                <span className="text-xs font-medium capitalize text-white/70 flex-1 truncate">
                  {formatMuscle(muscle)}
                </span>
                <span className="text-xs font-semibold tabular-nums text-white">{sets}</span>
                <div className="w-20 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (sets / Math.max(mrv, 1)) * 100)}%`,
                      backgroundColor: ZONE_COLOR[zone],
                    }}
                  />
                </div>
                <span className="text-[11px] font-medium text-white/35 w-12 text-right tabular-nums">
                  {mev}-{mrv}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex justify-center">
            <span className="px-4 py-1.5 rounded-full bg-white/[0.05] text-[11px] font-medium text-white/45">
              No sets logged in the last 7 days
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
