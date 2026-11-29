# Vocal Local — who narrated what, on which machine

Researched 2026-11-26. This file covers which units spoke, which screens they spoke on, and what was said. Each claim names its source.

There are three kinds of evidence, and they are not equally strong:

1. **Unit configuration files.** These are the strongest. There are 2,710 IntelliStar 1 per-headend configs from 2004–2005, plus 1,128 Weatherscan configs, all in `sources/i1-configs/I1-Configs.zip`. Every product block in them carries two flags:
   - `activeVocalCue`, the spoken product title
   - `activeVocal`, the spoken reading of the data

   These are what the machines were actually set to do. The counts below come from `docs/reference/vocal-local-tally.py` (see the note at the end).
2. **The recordings themselves.** The folder names in our clip library say which product each clip belongs to.
3. **Wikis.** These are community-written:
   - Wikipedia's [WeatherStar](https://en.wikipedia.org/wiki/WeatherStar) and [Local on the 8s](https://en.wikipedia.org/wiki/Local_on_the_8s) articles
   - The [TWC Archive](https://twcarchive.com/wiki/Vocal_Local) and the [Weather Channel Fandom](https://weatherchannel.fandom.com/wiki/WeatherStar_XL) wiki. Both refused direct fetches, so they are known only through search-engine excerpts.

## Machines

| Machine | Voice | Confidence | What the app has |
|---|---|---|---|
| WeatherStar III / 3000 | **None.** Warning tone only. | Wikipedia; our era guide | silent ✓ |
| WeatherStar 4000 | **Dan Chandler until 1995, then nothing.** It was a "narration track" that *introduced products* and never read data. Wikipedia: "Until 1995, the Star 4000 incorporated a narration track provided by Dan Chandler"; it "introduced forecast products presented in each flavor". Vocal Local was "technologically different" and came with the XL. | Wikipedia | v1 (1992–95): Chandler ✓, relabelled from 2001–04 on 2026-11-27. v2 (2005–09): silent ✓ (was Allan Jackson) |
| WeatherStar Jr | **No source for any narration.** It was a WS3000-class budget unit. | Absence of evidence | silent ✓ (was Allan Jackson) |
| WeatherStar XL | **Allen Jackson, from March 2000.** It was the first Vocal Local unit, and "not all XL systems have had this feature". | Wikipedia; TWC Archive excerpt | Allan Jackson ✓ |
| IntelliStar 1 | **Allen Jackson**, until retirement in 2014–15. He recorded an expanded set for the 2004 domestic launch. | Wikipedia; TWC Archive; the configs | Allan Jackson ✓ |
| IntelliStar 2 / 2 Jr | **Jim Cantore**. The ALPHA had no narration. | Wikipedia | Jim Cantore ✓ |
| Weatherscan | **Product titles only, and never the data.** In 1,128 configs, `activeVocal` is never set. `activeVocalCue` is set only on traffic and Spanish-radar products. Amy Bargeron's nine clips are Weatherscan product titles. | Configs | v1 / v2: Amy Bargeron, intros only ✓. Weatherscan Local (1999–2003): Allan Jackson, titles only ✓ (2026-11-28) |

Our own docs had this wrong in two places, now corrected:
- `docs/legacy-eras.md` said "Dan Chandler through 1995, then Allan Jackson" for the 4000, and "Jim Cantore" for the IntelliStar 1.
- `docs/user-manual.md` said "Chandler's voice" for the IntelliStar 2.

## Screens, from the IntelliStar 1 configs (2004–2005)

| Product | Markets | Title spoken | Data read |
|---|---:|---:|---:|
| Current Conditions | 2,369 | 100% | 100% |
| Text Forecast (36-hour / "Local Forecast") | 2,368 | 100% | 100% |
| Extended Forecast (5-day) | 2,370 | 100% | 100% |
| 7-Day Forecast | 2,369 | 100% | **0%** |
| NWS Headlines | 1,379 | 100% | 100% |
| Weather Bulletin | 2,588 | — | 100% |
| Regional Doppler Radar | 4,929 | about 47% | 0% |
| Traffic (report / flow / overview) | 616 | about 96% | 0% |
| Metro radar, Almanac, Hourly, 36-Hour graphic, Travel, Air Quality, Airport, Local Observations, Marine, Heat Safety | — | **never** | **never** |

So the IntelliStar 1 read out four things: current conditions, the text forecast, the 5-day extended forecast, and headlines and bulletins. The 7-Day, regional radar and traffic only got their titles. Everything else was silent.

These configs are a 2004–05 snapshot. Two later changes come from secondary sources:
- **May 2007:** narration was switched off for every local forecast during prime time, 8 pm to 1 am Eastern. (Wikipedia IntelliStar timeline, by excerpt)
- **2008:** an earlier search reported that extended-forecast narration was removed on March 20, 2008. A second search **could not confirm it**, so treat it as unverified.

## What each screen said

These come from the clip library's folder structure and the TWC Archive excerpts.

**Current Conditions.** The reading opens with a lead-in, either "Currently, the temperature is…" or "Currently in our area…", followed by the temperature, the sky ("under partly cloudy skies"), and the wind. The `Default_Phrases_Curr_Cond` titles ("our current conditions") are, per the TWC Archive, the generic narration "for when the Star can't process the audio codes". That makes them a **fallback in place of** the reading, not a title said in front of it. This is an inference, and an aircheck should confirm it.

**Text Forecast (36-hour).** On the XL this "is able to almost exactly match the text based forecast" (TWC Archive). Each period is read as name, conditions, high or low. Wind was added in July 2004, along with NWS bulletin reading.

**Extended Forecast.** This was "a short narration consisting of the overall highs or lows for the next week, and general conditions" (TWC Archive). It was a summary, not a day-by-day reading. The recordings match: `ID/D1_FIRST2` "As the week begins…", `Wx_Phrases_Groups_Expect` / `_Look_For` / `_Well_See`, and the highs and lows in `Temps_Ranges1/2`.

**"Your" and "Our".** In November 2004 Jackson's narration changed from "Your" to "Our" in every product (TWC Archive). Both sets survive in our library:
- `TOR001` "…issued for your area"
- `TORNADO_DEFAULT` "…issued for our area"

**Weatherscan.** One spoken title per product, such as "Your current conditions" or "The local Doppler radar". Nothing else.

## What should change in the app

Items are ordered by how far the app was from the record; each says what is done.

1. **Voices per machine.** Partly done 2026-11-26: the 4000 v2 and the Jr now default to silent. A voice can still be picked in Settings, under "not historically accurate". What's left:
   - The 4000 v1 is done, 2026-11-27. It was labelled 2001–04, when no 4000 spoke. It is now 1992–95 and keeps Chandler. The icons it serves turned out to be the 4000's March 1992 set, not the 1998 set its docblock claimed, so nothing visual had to change. His Local Update pool is gone, and his five-day clip was never used.
   - The "chandler" library is the 4000's own track. Its products are 4000 flavor products: the regional forecast and regional conditions, special regional information, cities nationwide, the long-range outlook, and the 36-hour forecast "from the National Weather Service". The wording matches the TWC Archive's flavor notes: "Your Local 36-Hour Forecast" on flavors D, F, J, K and N, "Coming up… But first" on E, H and M, and "Today's Regional Forecast" becoming "The Regional Forecast" in March 1994. Two parts may not be off a real 4000:
     - The five Local Update clips. That product started in April 1995, as his narration ended. Chandler recorded new lines for the WeatherSTAR 4000 Simulator in 2011–12, so these are probably those ([TWC Archive — Taiganet](https://www.twcarchive.com/wiki/Taiganet)).
     - One "five-day forecast" clip. The 4000's extended was three days from the start ([Wikipedia](https://en.wikipedia.org/wiki/WeatherStar)). The other 19 extended clips say "the extended forecast".
   - When his narration ended: most sources say spring 1995 (April 1 per Fandom, by May per the TWC Archive, around June per its Chandler page). One TWC Archive line says August 1992 was his final set, which fits with "set" meaning recording session, not airing.
   - Weatherscan Local (1999–2003): done 2026-11-28, titles only. Search excerpts of the TWC Archive say only two screens spoke at its launch, Current Conditions ("your current conditions") and the 36-hour forecast ("the forecast for your area"), that Weatherscan used only generic narrations, and that Jackson was its voice before Amy Bargeron. So those two screens get a title, held to "your" (every year is before the switch). The radar's title, "your local Doppler radar", was added 2026-11-28 from the user's memory of watching it: the sources describe only the launch, so it may have come later. Nothing else speaks. Alerts still read the warning, by choice rather than from a source.
2. **Which screens speak.** Done for the IntelliStar 1, 2026-11-26. Each product in its device profile carries `narration` ("read", "title" or "none"), set from the configs:
   - Data read: Now, Local Forecast and alerts.
   - Title only: the Week Ahead, Local Doppler and Traffic Pulse.
   - Silent: Daypart, Getaway, almanac, Latest Observations and feels-like.

   The app's Week Ahead is the 7-Day product, which got a title only. The 5-day Extended, which was read aloud, shared its slot at lower priority, and the app doesn't show it on this machine.

   What's left: the XL and the IntelliStar 2 still read every screen, because there are no configs for either. Applying the IntelliStar 1's rule to them would be a guess.
3. **Extended forecast as a summary.** This no longer applies to the IntelliStar 1, whose Week Ahead now gets only a title. It would apply if the app ever showed that machine's 5-day Extended.
4. **One lead-in for current conditions.** Drop the random `Default_Phrases_Curr_Cond` title that plays before "Currently, the temperature is". Those recordings were the fallback for when the unit couldn't read the data, so the app now introduces the reading twice.
5. **"Your" or "Our" by era.** Done for the IntelliStar 1, 2026-11-27. Devices carry `possessive`. The IntelliStar 1 is set to "our", so its Jackson draws only on his "our" titles and warnings, e.g. "A tornado warning has been issued for our area".
   - Its Local Forecast now opens straight onto the reading. Every Local Forecast and 36-hour title in the library says "your". The configs show the real unit spoke a title there, but which recording it used isn't known.
   - The XL's years (2000 on) straddle the switch, so it still hears either word.
6. **Wind in the 36-hour forecast** started in July 2004. The app reads it on every machine, which is fine for the IntelliStar 1. The XL should skip it, if strictness matters.
7. **Prime-time silence (optional).** From May 2007, the IntelliStar 1 didn't narrate from 8 pm to 1 am Eastern.
8. **Transcription typos.** Done 2026-11-27: 132 clips corrected, including "sleep" for sleet, "wins" for winds, "Wendy" for windy, "lights know" for light snow, and the headline product names. The app never shows or speaks this text; tests and tooling check clips against it. The longform matcher keeps its own copy, where two lines changed, and in a probe of real forecasts it picked the same clips before and after. Still open: `EXT_DEFAULT2` reads "hour week ahead". It is "our" or "your", and nobody has listened to it yet.
9. **IntelliStar 2 screens are unknown.** We have no IS2 configs, so Cantore still reads every screen.

## Re-running the tally

Run this from the repo root after unzipping the configs to a scratch directory. The machine is CPU-capped, so it runs under `taskset` and `nice`:

```
timeout 300 taskset -c 0-3 nice -n 19 python3 -I docs/reference/vocal-local-tally.py <unzipped>/I1-Configs
```

## Sources

- Configs: `sources/i1-configs/I1-Configs.zip` ([archive.org i1-configs](https://archive.org/details/i1-configs))
- [Wikipedia — WeatherStar](https://en.wikipedia.org/wiki/WeatherStar)
- [Wikipedia — Local on the 8s](https://en.wikipedia.org/wiki/Local_on_the_8s)
- [TWC Archive — Vocal Local](https://twcarchive.com/wiki/Vocal_Local) (search excerpts; direct fetch refused)
- [TWC Archive — Allen Jackson](https://twcarchive.com/wiki/Allen_Jackson)
- [Weather Channel Fandom — WeatherStar XL](https://weatherchannel.fandom.com/wiki/WeatherStar_XL) (search excerpts)
- [TWC Classics — WeatherStar XL timeline](https://twcclassics.com/information/weatherstar-xl-timeline.html)
- [TWC Classics — IntelliStar timeline](https://twcclassics.com/information/intellistar-timeline.html)
