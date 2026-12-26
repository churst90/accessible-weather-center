import type { Place } from "../../core/types";
import { ReportReader, reportKeys, type Report, type ReportReaderProps, type ReportText } from "./ReportReader";

const TEXT: ReportText = {
  id: "outlook",
  title: "Storm and fire outlooks",
  name: "the storm and fire outlooks",
  failed: "Couldn't read the storm and fire outlooks",
  noPlaces: "Set a home location first: the outlooks are read for your places.",
  leave: "O or Escape to return.",
  enter: "Enter reads a section, or a paragraph of a discussion",
  sources: "The risk at this place, then the forecasters' own words for the whole country, from the Storm Prediction Center.",
  readFirst: true
};

export const OUTLOOK_KEYS = reportKeys(TEXT);

/** The Storm Prediction Center's outlooks in effect, O from the scenes. */
export function OutlookReader({ outlooks, ...props }: ReportReaderProps & { outlooks: { report(place: Place): Promise<Report> } }) {
  return <ReportReader {...props} source={outlooks} text={TEXT} />;
}
