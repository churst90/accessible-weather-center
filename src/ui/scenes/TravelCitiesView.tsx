import type { TravelCitiesData, TravelCity } from "../../core/scenes/scenes/TravelCitiesScene";
import { useArrowGrid } from "../../a11y/useArrowGrid";
import { useAnnouncer } from "../../a11y/AnnouncerContext";
import { WeatherIcon, chooseIcon } from "../weatherscan/WeatherIcon";
import { SaidValue, SceneSection } from "./sceneSemantics";
import * as said from "../../core/said";
import { townName } from "../../core/places/placeName";

/**
 * Era-authentic Travel Cities — table of cities with an icon column, temp
 * column, conditions column. Matches the TWC Travel Cities presentation
 * used from WSXL onward: city name on the left, small weather icon, high
 * temp, short conditions. Left/right walks columns within a row; up/down
 * walks between cities.
 */
export function TravelCitiesView({ data }: { data: TravelCitiesData }) {
  const { cities } = data;
  const announcer = useAnnouncer();

  // 3 cells per city row: name | temp+icon | conditions.
  type Cell = { city: TravelCity; kind: "name" | "temp" | "cond" };
  const cells: Cell[] = [];
  for (const c of cities) {
    cells.push({ city: c, kind: "name" });
    cells.push({ city: c, kind: "temp" });
    cells.push({ city: c, kind: "cond" });
  }

  const { index } = useArrowGrid(
    cells,
    3,
    (c) => describe(c),
    announcer,
  );

  if (cities.length === 0) {
    return (
      <SceneSection>
        <p style={{ color: "var(--ws-text-dim)" }}>
          No travel cities configured. Press M to add favorites.
        </p>
      </SceneSection>
    );
  }

  return (
    <SceneSection className="ws-travel">
      <p className="ws-extended-hint">
        Left and right arrows walk columns, up and down walk between cities.
      </p>
      {/* A native table: the div grid with role=table relied on
          display: contents, which drops the roles in some browsers. The city
          is the row header, so a screen reader's table commands name it on
          every cell. Each cell's content sits in a div so the cell itself
          stays a table cell while its content lays out in a row. */}
      <table className="ws-travel-grid">
        <caption className="sr-only">Travel cities</caption>
        <thead>
          <tr className="ws-travel-header">
            <th scope="col">City</th>
            <th scope="col">Temperature</th>
            <th scope="col">Conditions</th>
          </tr>
        </thead>
        <tbody>
          {cities.map((city, rowIdx) => {
            const iconName = chooseIcon(city.condition ?? null, true);
            const baseIdx = rowIdx * 3;
            return (
              <tr className="ws-travel-row" key={`${city.name}-${city.state}`}>
                <th
                  scope="row"
                  className="ws-travel-cell"
                  data-focused={index === baseIdx}
                  aria-current={index === baseIdx ? "true" : undefined}
                >
                  <div className="ws-travel-name">
                    <span className="ws-travel-city">{city.name}</span>
                    {city.state && <span className="ws-travel-state">{city.state}</span>}
                  </div>
                </th>
                <td
                  className="ws-travel-cell"
                  data-focused={index === baseIdx + 1}
                  aria-current={index === baseIdx + 1 ? "true" : undefined}
                >
                  <div className="ws-travel-temp">
                    <WeatherIcon name={iconName} size={40} />
                    <span className="ws-travel-deg">
                      <SaidValue value={said.degrees(city.tempF ?? null)} />
                    </span>
                  </div>
                </td>
                <td
                  className="ws-travel-cell ws-travel-cond"
                  data-focused={index === baseIdx + 2}
                  aria-current={index === baseIdx + 2 ? "true" : undefined}
                >
                  <SaidValue value={{ text: city.condition ?? "—", speech: city.condition ?? "unavailable" }} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </SceneSection>
  );
}

function describe(c: { city: TravelCity; kind: "name" | "temp" | "cond" }): string {
  const temp = c.city.tempF != null ? `${c.city.tempF} degrees` : "temperature unknown";
  const cond = c.city.condition ?? "conditions unknown";
  switch (c.kind) {
    case "name": return `${townName(c.city)}.`;
    case "temp": return `${c.city.name}: ${temp}.`;
    case "cond": return `${c.city.name}: ${cond}.`;
  }
}
