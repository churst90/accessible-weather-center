// @ts-check
/**
 * Mutation testing. On demand, never in CI.
 *
 *   STRYKER_TARGET=queue npm run test:mutation
 *
 * Run it capped so it can't take over the machine. On Linux:
 *
 *   STRYKER_TARGET=queue timeout 3600 taskset -c 0-3 nice -n 19 npm run test:mutation
 *
 * Each target names the source it mutates and the test files that cover it.
 * Stryker reruns those tests once per mutant, so list only the files that
 * actually exercise the target: every extra file is paid for a thousand times.
 * The order below is the order to work through them; see docs/TODO.md M10.
 *
 * Reports go to reports/mutation/<target>.html and .json.
 */

/** @type {Record<string, { mutate: string[]; tests: string[]; timeoutMS?: number; excludedMutations?: string[] }>} */
const targets = {
  radar: {
    mutate: ["src/core/radar/**/*.ts"],
    tests: ["palette", "TileMath", "StormTracker", "StormScanner", "RainViewerSampler", "precipType", "precipLegend"]
  },
  queue: {
    mutate: ["src/a11y/AnnouncementQueue.ts", "src/a11y/modality.ts"],
    tests: ["AnnouncementQueue", "AnnouncementRegion"]
  },
  alerts: { mutate: ["src/core/alerts/**/*.ts"], tests: ["AlertWatcher", "FavoriteAlertWatcher"] },
  favorites: { mutate: ["src/core/alerts/FavoriteAlertWatcher.ts"], tests: ["FavoriteAlertWatcher"] },
  discussions: { mutate: ["src/core/discussions/**/*.ts"], tests: ["discussionParse", "DiscussionWatcher"] },
  afd: { mutate: ["src/core/afd/**/*.ts"], tests: ["afdParse", "afdReader", "afdWatcher"] },
  afdWatch: { mutate: ["src/core/afd/AfdWatcher.ts", "src/core/afd/offices.ts"], tests: ["afdWatcher", "afdReader"] },
  time: { mutate: ["src/core/time.ts"], tests: ["timeFormat"] },
  // Its tests run on real timers, so a mutant that stalls the loop shows up
  // as a timeout (which counts as caught) rather than a failure.
  scheduler: {
    mutate: ["src/core/scenes/SceneScheduler.ts"],
    tests: ["SceneScheduler", "lot8s", "usePauseWhileOpen"],
    timeoutMS: 15000
  },
  keyboard: { mutate: ["src/a11y/KeyboardRouter.ts"], tests: ["KeyboardRouter", "keysInFields"] },
  places: { mutate: ["src/core/places/PlacesStore.ts"], tests: ["PlacesStore"] },
  weather: {
    mutate: ["src/core/weather/WeatherService.ts", "src/core/weather/NwsClient.ts"],
    tests: ["NwsClient", "WeatherService", "ceilingAndPressure", "cityTicker", "monthPrecip"]
  },
  // Mostly wording. With string mutants on, thousands of "changed a word"
  // survivors would bury the logic ones.
  phrases: {
    mutate: ["src/audio/PhraseComposer.ts"],
    tests: [
      "PhraseComposer", "conditionCodes", "extendedSpans", "seqOrder",
      "precipAndAccumulation", "sceneNarrationMatrix", "audioNodeReuse",
      "forecastCodeTable", "alertAnnouncements", "windNarration", "longformMatch",
      "periodNames", "currentConditionsNarration"
    ],
    excludedMutations: ["StringLiteral"]
  }
};

const name = process.env.STRYKER_TARGET ?? "radar";
const target = targets[name];
if (!target) {
  throw new Error(`Unknown STRYKER_TARGET "${name}". Pick one of: ${Object.keys(targets).join(", ")}`);
}

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  testRunner: "command",
  commandRunner: { command: `node scripts/run-tests.mjs ${target.tests.join(" ")}` },
  mutate: target.mutate,
  mutator: { excludedMutations: target.excludedMutations ?? [] },
  // An allowlist. The repo holds about 13 GB of recordings and build output
  // that Stryker would otherwise copy into its sandbox.
  ignorePatterns: [
    "/*",
    "!/src",
    "!/tests",
    "!/scripts",
    "/scripts/*",
    "!/scripts/run-tests.mjs",
    "!/package.json",
    "!/tsconfig.json"
  ],
  concurrency: 2,
  timeoutMS: target.timeoutMS ?? 5000,
  reporters: ["clear-text", "progress", "html", "json"],
  htmlReporter: { fileName: `reports/mutation/${name}.html` },
  jsonReporter: { fileName: `reports/mutation/${name}.json` },
  tempDirName: ".stryker-tmp"
};
