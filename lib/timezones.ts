// Node and Chrome still report some zones by their old names.
const currentNames: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
};

export function currentTimeZoneName(name: string) {
  return currentNames[name] ?? name;
}

export function timeZoneNames() {
  return ["UTC", ...Intl.supportedValuesOf("timeZone").map(currentTimeZoneName)].sort();
}

export function isTimeZone(name: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    // Offsets such as "+05:30" are valid here but are not zone names.
    return /^[A-Za-z]/.test(name);
  } catch {
    return false;
  }
}
