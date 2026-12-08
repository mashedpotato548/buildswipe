import type { Tone } from "@/components/ui/status";
import type { RequesterStage } from "./machine";

/** The meaning carried by each stage word. Work in progress is "caution": something is happening, look again later. */
export const STAGE_TONE: Record<RequesterStage, Tone> = {
  preparing: "neutral",
  building: "caution",
  startingPreview: "caution",
  testing: "caution",
  ready: "positive",
  withValidator: "neutral",
  merged: "positive",
  rejected: "negative",
  changes: "caution",
  failed: "negative",
};
