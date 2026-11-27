import { test } from "node:test";
import assert from "node:assert/strict";
import { composeAlerts } from "../src/audio/PhraseComposer";
import { setClipReferenceTable } from "../src/audio/data/clipReferenceTable";
import fullTable from "../src/audio/data/clipReferenceTable.json";
import type { WeatherAlert } from "../src/core/types";
import type { NarratorId } from "../src/audio/manifests/narratorSchema";

setClipReferenceTable(fullTable as never);

/**
 * The recorded alert announcements all say a WARNING "has been issued".
 *
 * They were chosen by substring: any event containing "tornado" got "A
 * tornado warning has been issued for your area", a Tornado Watch included,
 * and anything containing "flood" got "A flash flood warning has been
 * issued", down to a Coastal Flood Advisory. A voice announcing a warning
 * that does not exist is the one thing this app must never say.
 */
const NARRATORS: NarratorId[] = ["allan-jackson", "jim-cantore"];

function alert(event: string, severity: WeatherAlert["severity"] = "Severe"): WeatherAlert {
  return {
    id: event, event, headline: `${event} in effect`, description: "", instruction: null,
    severity, certainty: "Likely", urgency: "Expected",
    sent: new Date(0), effective: new Date(0), expires: new Date(3_600_000),
    polygon: null, affectedZones: [], affectedAreaDescription: "Testville"
  };
}

const clipsOf = (alerts: WeatherAlert[], n: NarratorId) =>
  composeAlerts(alerts, "Testville", n).filter((s) => s.clip).map((s) => s.clip!);

const WARNINGS = [
  "tornado", "severe thunderstorm", "flash flood", "flood", "extreme wind",
  "hurricane", "blizzard", "ice storm", "tsunami", "earthquake"
];
/** Every "<event> warning" a clip says, longest name first so "flash flood" isn't also "flood". */
function warningsSaid(text: string): string[] {
  const found: string[] = [];
  let rest = text.toLowerCase();
  for (const w of [...WARNINGS].sort((a, b) => b.length - a.length)) {
    if (rest.includes(`${w} warning`)) {
      found.push(`${w} warning`);
      rest = rest.split(`${w} warning`).join(" ");
    }
  }
  return found;
}

test("no clip announces a warning that is not in effect", () => {
  const notWarnings = [
    "Tornado Watch", "Severe Thunderstorm Watch", "Flash Flood Watch", "Flood Watch",
    "Flood Advisory", "Coastal Flood Advisory", "Coastal Flood Warning", "Lakeshore Flood Warning",
    "Hurricane Watch", "Hurricane Force Wind Warning", "Hurricane Local Statement",
    "Blizzard Watch", "Ice Storm Watch", "Tsunami Advisory", "Tsunami Watch",
    // Not exact NWS names, so only the fuzzy fallback patterns can map them.
    "Tornado Watch Outline Update", "Blizzard Watch Update", "Flash Flood Statement",
    "Extreme Wind Watch", "Severe Weather Statement", "Special Weather Statement"
  ];
  const wrong: string[] = [];
  for (const n of NARRATORS) {
    for (const event of notWarnings) {
      for (const c of clipsOf([alert(event)], n)) {
        for (const said of warningsSaid(c.text ?? "")) {
          // "A Coastal Flood Warning" says "flood warning" and is right.
          if (!event.toLowerCase().includes(said)) wrong.push(`  ${n} "${event}": ${c.src} says "${c.text}"`);
        }
      }
    }
  }
  assert.deepEqual(wrong, [], `\n${wrong.join("\n")}`);
});

const clipsWith = (alerts: WeatherAlert[], n: NarratorId, narratorClips: boolean) =>
  composeAlerts(alerts, "Testville", n, undefined, { narratorClips }).filter((s) => s.clip).map((s) => s.clip!);

test("the alerts scene plays no beep or tone: the alert sound is played once, on arrival", () => {
  const events = ["Tornado Warning", "Flood Warning", "Hurricane Warning", "Winter Storm Warning",
    "Tornado Watch", "Dense Fog Advisory", "Wind Advisory"];
  for (const n of NARRATORS) {
    for (const event of events) {
      for (const severity of ["Extreme", "Severe", "Moderate", "Minor"] as const) {
        for (const c of clipsOf([alert(event, severity)], n)) {
          assert.doesNotMatch(c.src, /severe_weather_tone|_Beep\.mp3|Mnemonic/, `${n} "${event}" ${severity}: ${c.src}`);
        }
      }
    }
  }
});

test("an Act now warning opens with the narrator's own announcement", () => {
  const aj = (event: string) => clipsOf([alert(event)], "allan-jackson")[0].text;
  assert.match(aj("Tornado Warning"), /tornado warning has been issued/i);
  assert.match(aj("Severe Thunderstorm Warning"), /severe thunderstorm warning has been issued/i);
  assert.match(aj("Flash Flood Warning"), /flash flood warning has been issued/i);

  const jc: Array<[string, string]> = [
    ["Tornado Warning", "4_TOW"],
    ["Severe Thunderstorm Warning", "4_SVW"],
    ["Flash Flood Warning", "4_FFW"],
    ["Extreme Wind Warning", "4_EWW"],
    ["Tsunami Warning", "2_TSW"],
    ["Earthquake Warning", "2_TEQW"]
  ];
  for (const [event, spoken] of jc) {
    const clips = clipsOf([alert(event)], "jim-cantore");
    assert.equal(clips[0].src.split("/").pop(), `${spoken}.mp3`, event);
    assert.match(clips[0].text, new RegExp(event, "i"), `${event}: the announcement names it`);
  }
});

test("a Prepare warning does not get the crawl announcement, unless NWS rates it Extreme and Immediate", () => {
  // The crawl's "has been issued for our area" is for warnings that need
  // action now. A hurricane warning a day out is named, not announced.
  for (const event of ["Flood Warning", "Hurricane Warning", "Blizzard Warning", "Ice Storm Warning"]) {
    const clips = clipsOf([alert(event)], "jim-cantore");
    assert.ok(!clips.some((c) => /Crawl audio/.test(c.src)), `${event}: ${clips.map((c) => c.src).join(", ")}`);
  }
  const extreme = { ...alert("Hurricane Warning", "Extreme"), urgency: "Immediate" as const };
  assert.match(clipsOf([extreme], "jim-cantore")[0].src, /2_HUW\.mp3$/);
});

test("with narrator alert clips off, no recording announces an urgent warning", () => {
  for (const n of NARRATORS) {
    for (const event of ["Tornado Warning", "Severe Thunderstorm Warning", "Flash Flood Warning"]) {
      const clips = clipsWith([alert(event)], n, false);
      assert.ok(!clips.some((c) => warningsSaid(c.text ?? "").length > 0), `${n} "${event}": ${clips.map((c) => c.text).join(" | ")}`);
      assert.ok(!clips.some((c) => /Crawl audio|severe_warnings/i.test(c.src)), `${n} "${event}"`);
    }
  }
  // The screen-reader text is untouched.
  const text = composeAlerts([alert("Tornado Warning")], "Testville", "jim-cantore", undefined, { narratorClips: false })
    .map((s) => s.fallbackText);
  assert.ok(text.includes("1 active alert for Testville."));
});

test("a warning is announced even when a watch is listed first", () => {
  const set = [alert("Tornado Watch"), alert("Coastal Flood Advisory"), alert("Flash Flood Warning")];
  assert.match(clipsOf(set, "allan-jackson")[0].text, /flash flood warning/i);
  assert.match(clipsOf(set, "jim-cantore")[0].src, /4_FFW\.mp3$/);
});

test("a more dangerous warning wins over a less dangerous one", () => {
  const order = ["Tornado Warning", "Severe Thunderstorm Warning", "Flash Flood Warning",
    "Extreme Wind Warning", "Tsunami Warning", "Earthquake Warning"];
  for (let i = 0; i < order.length - 1; i++) {
    // The later (lower-priority) one listed first must not take the announcement.
    const clips = clipsOf([alert(order[i + 1]), alert(order[i])], "jim-cantore");
    assert.match(clips[0].text, new RegExp(order[i], "i"), `${order[i]} over ${order[i + 1]}`);
  }
  const aj = (events: string[]) => clipsOf(events.map((e) => alert(e)), "allan-jackson")[0].text;
  assert.match(aj(["Flash Flood Warning", "Tornado Warning"]), /tornado/i);
  assert.match(aj(["Flash Flood Warning", "Severe Thunderstorm Warning"]), /thunderstorm/i);
});

test("Allan Jackson: a river flood warning is not announced as a flash flood", () => {
  // His flood clip says "flash flood".
  const flood = clipsOf([alert("Flood Warning", "Severe")], "allan-jackson");
  assert.ok(!flood.some((c) => /flash flood/i.test(c.text ?? "")), "a river flood is not a flash flood");
});

test("event names are matched whole, whatever their case or padding", () => {
  const clips = clipsOf([alert("  TORNADO WARNING ")], "jim-cantore");
  assert.match(clips[0].src, /4_TOW\.mp3$/);
});

test("the spoken summary counts the alerts and reads each one", () => {
  const one = composeAlerts([alert("Tornado Watch")], "Testville", "allan-jackson", "UTC");
  const text = one.map((s) => s.fallbackText);
  assert.ok(text.includes("1 active alert for Testville."), text.join(" | "));
  assert.ok(text.some((t) => /^Tornado Watch\. Severity Severe, urgency Expected, expires .+\. Tornado Watch in effect\.$/.test(t)));
  const two = composeAlerts([alert("Tornado Watch"), alert("Flood Watch")], "Testville", "allan-jackson");
  assert.ok(two.some((s) => s.fallbackText === "2 active alerts for Testville."));
  assert.deepEqual(
    composeAlerts([], "Testville").map((s) => s.fallbackText),
    ["No active alerts for Testville."]
  );
});
