import type { LatLon } from "../core/types";
import type { NwrPlayer } from "./NwrPlayer";
import { nearestStation, nwrStations, refreshNwrStations, stationFor, stationMiles, stationPlace, stationSign, stationsByDistance, type NwrStation } from "./nwrStations";

/** Pressing 9 again within this moves on without connecting to the ones passed. */
export const TUNE_AFTER_MS = 700;

const OFF = "Weather Radio is off. Press 0 to turn it on.";

interface RadioSettings {
  nwrEnabled: boolean;
  nwrCallSign: string | null;
}

interface Deps {
  player: Pick<NwrPlayer, "connect" | "disconnect" | "getCallSign" | "getStatus" | "subscribeStatus">;
  settings: {
    get(): RadioSettings;
    update(patch: Partial<RadioSettings>): void;
    subscribe(fn: (s: RadioSettings) => void): () => void;
  };
  places: { home(): { coord: LatLon } | undefined; subscribe(fn: () => void): () => void };
  announce(text: string, channel: "ui" | "polite"): void;
  refresh?: () => Promise<string | null>;
}

/**
 * Weather Radio: which station it should be on, the keys that change it,
 * and what is said about it. NwrPlayer does the streaming.
 *
 * With no station chosen (`nwrCallSign` null) it follows home, to the
 * nearest station.
 */
export class WeatherRadio {
  private running = false;
  private stops: Array<() => void> = [];
  /** The station 9 has reached but not connected to yet. */
  private pending: string | null = null;
  private tuneTimer: ReturnType<typeof setTimeout> | null = null;
  /** The station found nearest home, kept while the radio is on so that a
   *  newly read list doesn't move a station that's playing. */
  private nearest: { at: LatLon; callSign: string } | null = null;
  private seen: RadioSettings = { nwrEnabled: false, nwrCallSign: null };
  /** 9 has just said this station, so "streaming from" it isn't said. */
  private justSaid: string | null = null;
  private lastSaid: "streaming" | "failed" | null = null;
  private listeners = new Set<() => void>();

  constructor(private readonly deps: Deps) {
    deps.player.subscribeStatus((status, info) => {
      this.sayStatus(status, info.callSign);
      this.changed();
    });
    deps.places.subscribe(() => this.sync());
  }

  /** Begin following the settings: once audio can play and home is known. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.seen = { nwrEnabled: false, nwrCallSign: this.deps.settings.get().nwrCallSign };
    this.stops.push(this.deps.settings.subscribe((s) => this.follow(s)));
  }

  /** Stop playing, whatever the settings say: closed to the tray. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    for (const off of this.stops.splice(0)) off();
    this.cancelTune();
    this.nearest = null;
    this.deps.player.disconnect();
    this.changed();
  }

  /** The 0 key. */
  toggle(): void {
    const on = !this.deps.settings.get().nwrEnabled;
    this.deps.settings.update({ nwrEnabled: on });
    this.deps.announce(on ? `Weather Radio on. ${this.stateWords()}` : "Weather Radio off.", "ui");
  }

  /** Shift+0. */
  say(): void {
    this.deps.announce(this.deps.settings.get().nwrEnabled ? this.stateWords() : OFF, "ui");
  }

  /** 9 and Shift+9: the next station farther from home, or nearer. */
  step(by: 1 | -1): void {
    if (!this.deps.settings.get().nwrEnabled) {
      this.deps.announce(OFF, "ui");
      return;
    }
    const home = this.deps.places.home()?.coord ?? null;
    const list = home ? stationsByDistance(home) : [...nwrStations()];
    const current = this.pending ?? this.wanted();
    let i = list.findIndex((s) => s.callSign === current);
    if (i >= 0) i += by;
    else i = this.besideUnlisted(list, current, home, by);
    if (i < 0 || i >= list.length) {
      const end = by > 0 ? list.length - 1 : 0;
      this.deps.announce(`${by > 0 ? "Farthest" : "Nearest"} station. ${this.withPosition(list, end, home)}`, "ui");
      return;
    }
    this.pending = list[i].callSign;
    if (this.tuneTimer) clearTimeout(this.tuneTimer);
    this.tuneTimer = setTimeout(() => this.tune(), TUNE_AFTER_MS);
    this.deps.announce(this.withPosition(list, i, home), "ui");
    this.changed();
  }

  /** Read which stations are streaming. A station found nearest home that
   *  turns out not to be, and isn't playing, gives way to one that is. */
  async refresh(): Promise<void> {
    const failed = await (this.deps.refresh ?? refreshNwrStations)();
    if (failed !== null) return;
    const now = this.nearest?.callSign;
    if (now && this.deps.player.getStatus() !== "streaming" && !nwrStations().some((s) => s.callSign === now)) this.nearest = null;
    this.sync();
    this.changed();
  }

  /** The station on screen, or null when there's nothing to show. */
  label = (): string | null => {
    if (!this.running || !this.deps.settings.get().nwrEnabled) return null;
    const cs = this.pending ?? this.wanted();
    if (!cs) return null;
    const s = stationFor(cs);
    const where = s.city ? `${stationSign(s)} ${s.city}, ${s.state}` : stationSign(s);
    const status = this.pending ? "connecting" : this.deps.player.getStatus();
    if (status === "failed") return `Weather Radio: ${stationSign(s)} unavailable`;
    return status === "streaming" ? `Weather Radio: ${where}` : `Weather Radio: connecting to ${where}`;
  };

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  private follow(s: RadioSettings): void {
    const turnedOn = s.nwrEnabled && !this.seen.nwrEnabled;
    if (!s.nwrEnabled || s.nwrCallSign !== this.seen.nwrCallSign) this.cancelTune();
    if (!s.nwrEnabled) this.nearest = null;
    this.seen = { nwrEnabled: s.nwrEnabled, nwrCallSign: s.nwrCallSign };
    this.sync();
    this.changed();
    if (turnedOn) void this.refresh();
  }

  /** The station the settings ask for: the chosen one, or the nearest. */
  private wanted(): string | null {
    const chosen = this.deps.settings.get().nwrCallSign;
    if (chosen) return chosen;
    const at = this.deps.places.home()?.coord;
    if (!at) return null;
    if (this.nearest?.at.lat !== at.lat || this.nearest.at.lon !== at.lon) {
      const s = nearestStation(at);
      this.nearest = s && { at, callSign: s.callSign };
    }
    return this.nearest?.callSign ?? null;
  }

  /** Put the player on the wanted station. One it gave up on is tried again. */
  private sync(): void {
    if (!this.running) return;
    const { player, settings } = this.deps;
    const cs = settings.get().nwrEnabled ? this.wanted() : null;
    if (!cs) player.disconnect();
    else if (player.getCallSign() !== cs || player.getStatus() === "failed") player.connect(cs);
  }

  private cancelTune(): void {
    if (this.tuneTimer) clearTimeout(this.tuneTimer);
    this.tuneTimer = null;
    this.pending = null;
  }

  private tune(): void {
    const cs = this.pending;
    this.cancelTune();
    if (!cs) return;
    const { player, settings, places } = this.deps;
    if (player.getCallSign() !== cs || player.getStatus() !== "streaming") this.justSaid = cs;
    const at = places.home()?.coord;
    const isNearest = !!at && nearestStation(at)?.callSign === cs;
    if (isNearest) this.nearest = { at, callSign: cs };
    settings.update({ nwrCallSign: isNearest ? null : cs });
  }

  /** Where 9 goes from a station that isn't in the list, by its distance. */
  private besideUnlisted(list: NwrStation[], callSign: string | null, home: LatLon | null, by: 1 | -1): number {
    const from = callSign ? stationMiles(stationFor(callSign), home) : null;
    if (from === null) return 0;
    const farther = list.findIndex((s) => (stationMiles(s, home) ?? Infinity) > from);
    const next = farther < 0 ? list.length : farther;
    return by > 0 ? next : next - 1;
  }

  private withPosition(list: NwrStation[], i: number, home: LatLon | null): string {
    return `${this.describe(list[i], home)}. ${i + 1} of ${list.length}.`;
  }

  /** "KEC65, Minneapolis, Minnesota, 12 miles from home". */
  private describe(s: NwrStation, home: LatLon | null = this.deps.places.home()?.coord ?? null): string {
    const mi = stationMiles(s, home);
    const n = mi === null ? null : Math.round(mi);
    const away = n === null ? "" : n < 1 ? "less than a mile from home" : `${n.toLocaleString("en-US")} ${n === 1 ? "mile" : "miles"} from home`;
    return [stationSign(s), stationPlace(s), away].filter(Boolean).join(", ");
  }

  private stateWords(): string {
    const cs = this.pending ?? this.wanted();
    if (!cs) return "No station is chosen. Choose one in Settings.";
    const s = stationFor(cs);
    const status = this.pending ? "connecting" : this.deps.player.getStatus();
    if (status === "failed") return `${stationSign(s)} is unavailable.`;
    return `${status === "streaming" ? "Playing" : "Connecting to"} ${this.describe(s)}.`;
  }

  /** Connecting and reconnecting are silent: said each time, they'd be noise. */
  private sayStatus(status: string, callSign: string | null): void {
    // Stopped for the tray, it isn't news when it streams again on reopening.
    if (status === "idle" && this.running) this.lastSaid = null;
    if ((status !== "streaming" && status !== "failed") || status === this.lastSaid || !callSign) return;
    this.lastSaid = status;
    const said = this.justSaid === callSign;
    this.justSaid = null;
    const sign = stationSign(stationFor(callSign));
    if (status === "failed") this.deps.announce(`Weather Radio station ${sign} is unavailable. Press 9 for the next station.`, "ui");
    else if (!said) this.deps.announce(`Weather Radio streaming from ${sign}.`, "polite");
  }
}
