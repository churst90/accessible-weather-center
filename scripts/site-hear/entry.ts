/**
 * The website's "Hear it" button: the app's own current-conditions
 * narration, built for the home page's weather panel (../awc-site, js/wx.js)
 * by scripts/build-site-hear.mjs. The clips are the media library the site
 * already serves at /assets/, so only this script is new there.
 *
 * Played the way PhraseSequencer plays them: every clip fetched and decoded
 * at once, then started on the audio clock 80 ms after the one before ends.
 * A clip that won't load is left out, as the app leaves one out.
 */
import { composeCurrentConditions, shouldUseClip } from "../../src/audio/PhraseComposer";
import type { Observation } from "../../src/core/types";

export interface SiteObservation {
  name: string;
  lat: number;
  lon: number;
  /** ISO time of the observation. */
  at: string;
  tempF: number | null;
  condition: string | null;
  windMph: number | null;
  windDeg: number | null;
  gustMph: number | null;
}

const GAP_S = 0.08;

/** The clips Allan Jackson says for an observation, in order. */
export function clipsFor(o: SiteObservation): string[] {
  const obs = {
    placeId: "site", observedAt: new Date(o.at), temperatureF: o.tempF, feelsLikeF: null, dewpointF: null,
    humidityPct: null, windDirDeg: o.windDeg, windSpeedMph: o.windMph, windGustMph: o.gustMph,
    pressureInHg: null, visibilityMi: null, conditionText: o.condition, conditionIcon: null
  } as Observation;
  return composeCurrentConditions(obs, o.name, "allan-jackson", { lat: o.lat, lon: o.lon })
    .filter((s) => shouldUseClip(s, "likely"))
    .map((s) => s.clip!.src);
}

/**
 * Play an observation on `ctx`, which the caller made in its click handler
 * so the browser lets it sound. Resolves when the last clip ends, or at
 * once on stop().
 */
export function play(ctx: AudioContext, o: SiteObservation): { done: Promise<void>; stop: () => void } {
  const nodes: AudioBufferSourceNode[] = [];
  let stopped = false;
  let finish = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });
  const stop = () => {
    stopped = true;
    for (const n of nodes) { try { n.stop(); } catch { /* not started */ } }
    finish();
  };
  void (async () => {
    const buffers = await Promise.all(clipsFor(o).map(async (src) => {
      try {
        const res = await fetch(encodeURI(src));
        if (!res.ok) return null;
        return await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {
        return null;
      }
    }));
    if (stopped) return;
    let at = ctx.currentTime + 0.05;
    let last: AudioBufferSourceNode | null = null;
    for (const b of buffers) {
      if (!b) continue;
      const n = ctx.createBufferSource();
      n.buffer = b;
      n.connect(ctx.destination);
      n.start(at);
      nodes.push(n);
      at += b.duration + GAP_S;
      last = n;
    }
    if (last) last.onended = finish;
    else finish();
  })();
  return { done, stop };
}
