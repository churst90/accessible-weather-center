/**
 * The recorded line after each alert sound (src/audio/voiceLines.ts): which
 * line goes with which news, and that every line has its file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { VOICE_LINES, voiceSrc } from "../src/audio/voiceLines";
import { AlertTones, LINE_GAP_S, VOICE_GAP_S } from "../src/audio/AlertTones";
import type { AudioMixer } from "../src/audio/AudioMixer";
import { alertVoice, eventLine, type AlertHeard } from "../src/core/alerts/alertVoice";
import { radarCue, type RadarNews, type RadarStatusKind } from "../src/radar/level3/service";
import type { StormAnnouncement } from "../src/radar/level3/narrate";
import type { StormEvent } from "../src/radar/level3/stormEvents";
import type { PlaceAnnouncement } from "../src/radar/mrms/placeNews";
import { reportVoice, type ReportAt } from "../src/radar/reports/stormReports";
import { tropicalVoice, type TropicalNotice } from "../src/core/tropical/TropicalWatcher";
import type { WeatherAlert } from "../src/core/types";

const HOME = { name: "Mayfield", coord: { lat: 36.741, lon: -88.637 }, timeZone: "America/Chicago", isHome: true };
const FAVORITE = { ...HOME, name: "Paducah", isHome: false };

function storm(events: Array<Pick<StormEvent, "kind" | "tier"> & Record<string, unknown>>, near: "home" | "place" | null = null): StormAnnouncement {
  const tier = Math.min(...events.map((e) => e.tier)) as StormAnnouncement["tier"];
  return { events, tier, near: near !== null, nearHome: near === "home", text: "", title: "", body: "" } as unknown as StormAnnouncement;
}

function news(over: { spoken?: StormAnnouncement[]; places?: PlaceAnnouncement[]; statusKinds?: RadarStatusKind[] } = {}): RadarNews {
  return { summary: null, spoken: [], more: null, notices: [], cue: null, status: [], places: [], ...over };
}

const place = (kind: PlaceAnnouncement["kind"], tier: 2 | 3, at = HOME, quiet = false): PlaceAnnouncement =>
  ({ kind, place: at, tier, text: kind, title: kind, quiet });

test("the radar's own detections: three beeps for tornado signs, two for urgent, each with its line", () => {
  const cases: Array<[Pick<StormEvent, "kind" | "tier"> & Record<string, unknown>, string, string]> = [
    [{ kind: "debris", tier: 1 }, "radarCritical", "radar-debris"],
    [{ kind: "debris", tier: 2 }, "radarCritical", "radar-debris-possible"],
    [{ kind: "tvs-appeared", tier: 1 }, "radarCritical", "radar-tvs"],
    [{ kind: "rotation-near-ground", tier: 2 }, "radarCritical", "radar-rotation-ground"],
    [{ kind: "etvs-appeared", tier: 2 }, "radarUrgent", "radar-tvs-aloft"],
    [{ kind: "rotation-appeared", tier: 2, rank: 8 }, "radarUrgent", "radar-rotation-strong"],
    [{ kind: "rotation-measured", tier: 2, couplet: { vrotKt: 45 } }, "radarUrgent", "radar-rotation-strong"],
    [{ kind: "rotation-strengthened", tier: 2 }, "radarUrgent", "radar-rotation-stronger"],
    [{ kind: "bow", tier: 2 }, "radarUrgent", "radar-bow"],
    [{ kind: "hail-size", tier: 2 }, "radarUrgent", "radar-hail"],
    [{ kind: "debris-ended", tier: 3 }, "radarUpdate", "radar-debris-ended"],
    [{ kind: "tvs-ended", tier: 3 }, "radarUpdate", "radar-tvs-ended"]
  ];
  for (const [e, level, line] of cases) {
    assert.deepEqual(radarCue(news({ spoken: [storm([e])] })), { level, voice: [line] }, e.kind);
  }
});

test("rotation's line says the strength its words do", () => {
  const line = (e: Pick<StormEvent, "kind" | "tier"> & Record<string, unknown>) => radarCue(news({ spoken: [storm([e])] }))?.voice[0];
  assert.equal(line({ kind: "rotation-appeared", tier: 2, rank: 5 }), "radar-rotation-moderate");
  assert.equal(line({ kind: "rotation-appeared", tier: 2, rank: 7 }), "radar-rotation-moderate");
  assert.equal(line({ kind: "rotation-appeared", tier: 2, rank: 11 }), "radar-rotation-strong");
  assert.equal(line({ kind: "rotation-appeared", tier: 2, rank: 12 }), "radar-rotation-very-strong");
  assert.equal(line({ kind: "rotation-measured", tier: 2, couplet: { vrotKt: 59 } }), "radar-rotation-strong");
  assert.equal(line({ kind: "rotation-measured", tier: 2, couplet: { vrotKt: 60 } }), "radar-rotation-very-strong");
  const track = (band: PlaceAnnouncement["band"]) => radarCue(news({ places: [{ ...place("rotation-passed", 2), band }] }))?.voice[0];
  assert.equal(track("strong"), "mosaic-rotation-track");
  assert.equal(track("very strong"), "mosaic-rotation-track-very-strong");
});

test("routine radar news is one smooth beep with no line, and only when it has a notification", () => {
  assert.deepEqual(radarCue(news({ spoken: [storm([{ kind: "rotation-appeared", tier: 3 }], "place")] })), { level: "radar", voice: [] });
  assert.deepEqual(radarCue(news({ spoken: [storm([{ kind: "hail-size", tier: 3 }], "home")] })), { level: "radar", voice: [] }, "smaller hail is tone only");
  assert.equal(radarCue(news({ spoken: [storm([{ kind: "new-storm", tier: 4 }])] })), null, "far off: said, not sounded");
  assert.equal(radarCue(news()), null);
});

test("where comes after the line: home before a favorite", () => {
  assert.deepEqual(radarCue(news({ spoken: [storm([{ kind: "tvs-appeared", tier: 1 }], "home")] }))?.voice, ["radar-tvs", "where-home"]);
  assert.deepEqual(radarCue(news({ spoken: [storm([{ kind: "bow", tier: 2 }], "place")] }))?.voice, ["radar-bow", "where-place"]);
  assert.deepEqual(radarCue(news({ places: [place("lightning-close", 2, FAVORITE)] }))?.voice, ["lightning-close", "where-place"]);
});

test("NOAA's estimates and the satellite's lightning are two beeps with no tick", () => {
  const cases: Array<[PlaceAnnouncement["kind"], string]> = [
    ["hail-started", "mosaic-giant-hail"],
    ["hail-grew", "mosaic-giant-hail"],
    ["rotation-passed", "mosaic-rotation-track"],
    ["probsevere", "model-tornado"],
    ["lightning-close", "lightning-close"]
  ];
  for (const [kind, line] of cases) {
    assert.deepEqual(radarCue(news({ places: [place(kind, 2)] })), { level: "radarEstimate", voice: [line, "where-home"] }, kind);
  }
  assert.deepEqual(radarCue(news({ places: [place("hail-started", 3)] })), { level: "radar", voice: [] }, "smaller hail: the routine beep");
  assert.equal(radarCue(news({ places: [place("lightning-started", 3, HOME, true)] })), null, "a quiet notice has no sound");
});

test("a radar that stops is two soft beeps; one back is one; the office's notice has none", () => {
  assert.deepEqual(radarCue(news({ statusKinds: ["stopped"] })), { level: "radarOffline", voice: ["radar-offline"] });
  assert.deepEqual(radarCue(news({ statusKinds: ["back"] })), { level: "radarUpdate", voice: ["radar-online"] });
  assert.equal(radarCue(news({ statusKinds: ["message"] })), null);
});

test("one sound a batch: the most pressing, and its line alone", () => {
  const batch = news({
    spoken: [storm([{ kind: "bow", tier: 2 }], "place"), storm([{ kind: "tvs-appeared", tier: 1 }], "home")],
    places: [place("probsevere", 2)],
    statusKinds: ["stopped", "back"]
  });
  assert.deepEqual(radarCue(batch), { level: "radarCritical", voice: ["radar-tvs", "where-home"] });
  assert.equal(radarCue(news({ spoken: [storm([{ kind: "bow", tier: 2 }])], places: [place("probsevere", 2)] }))?.level, "radarUrgent", "the radar's own reading before an estimate");
  assert.equal(radarCue(news({ places: [place("probsevere", 2)], statusKinds: ["stopped"] }))?.level, "radarEstimate");
  assert.equal(radarCue(news({ spoken: [storm([{ kind: "tvs-ended", tier: 3 }])], statusKinds: ["stopped"] }))?.level, "radarOffline");
});

function alert(event: string, over: Partial<WeatherAlert> = {}): WeatherAlert {
  return {
    id: event, event, headline: `${event} issued May 20 at 3:00PM CDT by NWS Norman OK`,
    description: "", instruction: null, severity: "Severe", certainty: "Likely", urgency: "Expected",
    sent: new Date(0), effective: new Date(0), expires: new Date(3_600_000),
    polygon: null, affectedZones: [], affectedAreaDescription: "Cleveland, OK",
    ...over
  };
}
const heard = (a: WeatherAlert, kind: AlertHeard["change"]["kind"] = "new"): AlertHeard => ({ alert: a, change: { kind } });

test("an alert's line is its event's name", () => {
  assert.deepEqual(alertVoice([heard(alert("Tornado Warning"))], "actNow"), ["alert-tornado-warning"]);
  assert.deepEqual(alertVoice([heard(alert("Winter Storm Watch"))], "watch"), ["alert-winter-storm-watch"]);
  assert.deepEqual(alertVoice([heard(alert("Shelter In Place Warning"))], "actNow"), ["alert-shelter-in-place"]);
  assert.deepEqual(alertVoice([heard(alert("Hazardous Weather Outlook"))], "advisory"), ["level-advisory"], "no line of its own: its level's");
  assert.deepEqual(alertVoice([heard(alert("Volcano Warning"))], "prepare"), ["level-prepare"]);
});

test("the line is for the alert the sound is for, not the first in the round", () => {
  const round = [heard(alert("Wind Advisory")), heard(alert("Severe Thunderstorm Warning")), heard(alert("Tornado Watch"))];
  assert.deepEqual(alertVoice(round, "actNow"), ["alert-severe-thunderstorm-warning"]);
  assert.deepEqual(alertVoice(round, null), []);
});

test("the highest tiers say so first", () => {
  const tag = (t: WeatherAlert["threatTags"]) => ({ threatTags: t });
  assert.deepEqual(alertVoice([heard(alert("Tornado Warning", tag({ tornadoDamageThreat: "CATASTROPHIC" })))], "emergency"), ["alert-tornado-emergency"]);
  assert.deepEqual(alertVoice([heard(alert("Tornado Warning", { description: "...TORNADO EMERGENCY FOR\nMOORE..." }))], "emergency"), ["alert-tornado-emergency"]);
  assert.deepEqual(alertVoice([heard(alert("Flash Flood Warning", { description: "This is a FLASH FLOOD EMERGENCY for Waverly." }))], "emergency"), ["alert-flash-flood-emergency"]);
  assert.deepEqual(alertVoice([heard(alert("Severe Thunderstorm Warning", tag({ thunderstormDamageThreat: "DESTRUCTIVE" })))], "emergency"), ["alert-destructive-thunderstorm"]);
  assert.deepEqual(alertVoice([heard(alert("Tornado Warning", tag({ tornadoDamageThreat: "CONSIDERABLE" })))], "emergency"), ["alert-pds", "alert-tornado-warning"]);
  assert.deepEqual(alertVoice([heard(alert("Tornado Watch", { description: "THIS IS A PARTICULARLY DANGEROUS SITUATION" }))], "prepare"), ["alert-pds", "alert-tornado-watch"]);
  assert.deepEqual(alertVoice([heard(alert("Tornado Warning", { description: "Emergency management reported a tornado." }))], "actNow"), ["alert-tornado-warning"], "not bare 'emergency'");
});

test("an all-clear or extension says which alert, then what changed", () => {
  assert.deepEqual(alertVoice([heard(alert("Tornado Warning"), "ended")], "allClear"), ["alert-tornado-warning", "change-ended"]);
  assert.deepEqual(alertVoice([heard(alert("Flood Warning"), "cancelled")], "allClear"), ["alert-flood-warning", "change-cancelled"]);
  assert.deepEqual(alertVoice([heard(alert("Flood Warning"), "extended")], "advisory"), ["alert-flood-warning", "change-extended"]);
  assert.deepEqual(alertVoice([heard(alert("Tornado Warning"), "upgraded")], "actNow"), ["alert-tornado-warning"]);
});

test("every event with a recorded line finds it", () => {
  const recorded = VOICE_LINES.filter((id) => id.startsWith("alert-") && /-(warning|watch|advisory|statement|alert)$/.test(id));
  for (const id of recorded) {
    const event = id.slice("alert-".length).replace(/-/g, " ");
    assert.equal(eventLine(event), id, event);
  }
  assert.equal(eventLine("Evacuation Immediate"), "alert-evacuation-immediate");
  assert.equal(eventLine("Civil Danger Warning"), "alert-civil-danger");
});

test("storm reports: a tornado's line first, otherwise one report's or several", () => {
  const r = (kind: ReportAt["report"]["kind"]) => ({ report: { kind } }) as ReportAt;
  assert.deepEqual(reportVoice([r("hail"), r("tornado")]), ["report-tornado"]);
  assert.deepEqual(reportVoice([r("flashFlood")]), ["report-flash-flood"]);
  assert.deepEqual(reportVoice([r("hail"), r("gust")]), ["report-several"]);
  assert.deepEqual(reportVoice([]), []);
});

test("a hurricane or tropical storm says which; a depression has no line", () => {
  const n = (type: string, category = 0) => ({ storm: { type, category } }) as TropicalNotice;
  assert.deepEqual(tropicalVoice([n("TS"), n("HU", 2)]), ["tropical-hurricane"]);
  assert.deepEqual(tropicalVoice([n("TS")]), ["tropical-storm"]);
  assert.deepEqual(tropicalVoice([n("TD")]), []);
});

test("every line has its file in the media library", { skip: !existsSync("assets/shared/sounds/voice") && "no media library" }, () => {
  const missing = VOICE_LINES.filter((id) => !existsSync(`.${voiceSrc(id)}`));
  assert.deepEqual(missing, []);
});

/** An alert player on a fake context: which files it fetched, and when each part started.
 *  A part ends at once, unless `ends` is false: then it plays until the test ends it. */
function player(ends = true) {
  const fetched: string[] = [];
  const starts: number[] = [];
  const buffer = (duration: number) => ({ duration, getChannelData: () => new Float32Array(Math.ceil(duration * 8000)) });
  const ctx = {
    state: "running", currentTime: 0, sampleRate: 8000,
    createBuffer: (_c: number, n: number, rate: number) => buffer(n / rate),
    decodeAudioData: async () => buffer(1),
    createBufferSource: () => {
      const src = {
        buffer: null as { duration: number } | null, onended: null as (() => void) | null,
        connect() {}, disconnect() {}, stop() {},
        start(at: number) { starts.push(at); if (ends) setTimeout(() => src.onended?.(), 0); }
      };
      return src;
    }
  };
  const mixer = { context: () => ctx, alertBus: () => ({}), holdForAlert() {}, releaseAlert() {} } as unknown as AudioMixer;
  globalThis.fetch = (async (url: string) => {
    fetched.push(url);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
  }) as unknown as typeof fetch;
  return { tones: new AlertTones(mixer), fetched, starts };
}

test("the lines are said only while the window is closed", async () => {
  const { tones, fetched, starts } = player();
  await tones.playCue("actNow", { voice: ["alert-tornado-warning"] });
  assert.deepEqual(fetched, [], "open: the scenes' narration says it");
  assert.equal(starts.length, 1, "the sound alone");

  tones.setLines(true);
  starts.length = 0;
  await tones.playCue("allClear", { voice: ["alert-tornado-warning", "change-ended"] });
  assert.deepEqual(fetched, [voiceSrc("alert-tornado-warning"), voiceSrc("change-ended")]);
  assert.equal(starts.length, 3, "the sound, then both lines");
  const sound = starts[1] - VOICE_GAP_S;
  assert.ok(sound > 0, "the line after the sound");
  assert.ok(Math.abs(starts[2] - (starts[1] + 1 + LINE_GAP_S)) < 1e-9, "the second line after the first");

  tones.setLines(false);
  fetched.length = 0;
  await tones.playCue("radarCritical", { voice: ["radar-tvs", "where-home"] });
  assert.deepEqual(fetched, [], "open again: none");
});

test("opening the window stops a line that's playing, not the sound", async () => {
  const { tones } = player(false);
  tones.setLines(true);
  const stopped: number[] = [];
  const real = (tones as unknown as { playing: { stop(): void; onended: (() => void) | null }[] });
  const playing = tones.playCue("actNow", { voice: ["alert-tornado-warning"] });
  await new Promise((r) => setImmediate(r));
  real.playing.forEach((src, i) => { src.stop = () => { stopped.push(i); src.onended?.(); }; });
  tones.setLines(false);
  assert.deepEqual(stopped, [1]);
  await playing;
});
