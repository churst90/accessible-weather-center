/**
 * An arrow-key announcement: what the item says, then where it is in the
 * list, with a full stop between. Without it "Wind NW 10 4 of 9" runs the
 * numbers together, and "December 1 5 of 8" sounds like the 15th.
 *
 * A trailing colon, comma or semicolon gives way to the stop; an item that
 * already ends a sentence, closing quote or bracket included, keeps its own.
 */
export function withPosition(said: string, index: number, length: number): string {
  const text = said.trimEnd().replace(/[:,;]+$/, "");
  const ended = /[.!?]["'”’)\]]*$/.test(text);
  return `${ended ? text : `${text}.`} ${index + 1} of ${length}.`;
}
