/** U.S. states and territories by postal code, as they are said. */
const NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "the District of Columbia", PR: "Puerto Rico", GU: "Guam", VI: "the U.S. Virgin Islands",
  AS: "American Samoa", MP: "the Northern Mariana Islands"
};

/** "Alabama" for "AL"; anything unknown comes back as given. */
export function stateName(code: string): string {
  return NAMES[code.trim().toUpperCase()] ?? code.trim();
}

/** A postal code we have a name for, either case. */
export function isStateCode(code: string): boolean {
  return Object.hasOwn(NAMES, code.trim().toUpperCase());
}
