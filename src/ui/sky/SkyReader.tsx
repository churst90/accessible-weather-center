import type { Place } from "../../core/types";
import { ReportReader, reportKeys, type Report, type ReportReaderProps, type ReportText } from "../report/ReportReader";

const TEXT: ReportText = {
  id: "sky",
  title: "Tonight's sky",
  name: "tonight's sky",
  failed: "Couldn't work out tonight's sky",
  noPlaces: "Set a home location first: tonight's sky is worked out for your places.",
  leave: "S or Escape to return.",
  enter: "Enter reads a section",
  sources:
    "Worked out for this place's latitude and longitude. Clouds from the National Weather Service, the aurora " +
    "forecast from NOAA's Space Weather Prediction Center, the space station's orbit from CelesTrak."
};

export const SKY_KEYS = reportKeys(TEXT);

/** Tonight's sky, S from the scenes: the night, the moon and clouds, the
 *  planets, what's coming up, the aurora and the space station. */
export function SkyReader({ sky, ...props }: ReportReaderProps & { sky: { report(place: Place): Promise<Report> } }) {
  return <ReportReader {...props} source={sky} text={TEXT} />;
}
