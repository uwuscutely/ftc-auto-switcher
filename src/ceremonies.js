"use strict";

const ceremonyDefaults = {
  enabled: false, display: true, breaks: "", center: true, input: 3,
  page: 1, row: 0, column: 2, obs: false, port: 4455,
  matchScene: "Matches", awardScene: "Awards",
};

function breakLabels(value) {
  if (typeof value !== "string" || value.length > 250)
    throw Error("Check the playoff break list.");
  if (!value.trim()) return [];
  const labels = value.toUpperCase().split(",").map(item => item.trim());
  if (labels.some(item => !/^(?:M|F)?[1-9]\d{0,2}$/.test(item)))
    throw Error("Use comma-separated playoff numbers or finals, such as 8, 9, 10, F1.");
  return [...new Set(labels.map(item => /^\d/.test(item) ? "M" + item : item))];
}

function validateCeremony(input) {
  const c = { ...ceremonyDefaults };
  if (input !== undefined) {
    if (!input || Array.isArray(input) || typeof input !== "object") throw Error("Invalid ceremony settings");
    for (const key of Object.keys(c)) {
      if (Object.hasOwn(input, key)) {
        if (typeof input[key] !== typeof c[key]) throw Error("Invalid ceremony option " + key);
        c[key] = input[key];
      }
    }
  }
  breakLabels(c.breaks);
  for (const [key,min,max] of [["input",1,4],["page",1,99],["row",0,31],["column",0,31],["port",1,65535]]) {
    if (!Number.isInteger(c[key]) || c[key]<min || c[key]>max) throw Error("Invalid ceremony " + key);
  }
  if (c.enabled && !c.center && !c.obs) throw Error("Select Center Camera or OBS Scenes.");
  if (c.enabled && c.obs && (!c.matchScene.trim() || !c.awardScene.trim() || c.matchScene === c.awardScene))
    throw Error("Choose two different OBS scenes.");
  return c;
}

function scheduled(c, match) {
  if (!c.enabled || typeof match?.shortName !== "string") return false;
  // Only match explicit FTC playoff labels. Q8, P8 and bare 8 are ambiguous.
  return breakLabels(c.breaks).includes(match.shortName.trim().toUpperCase());
}

const displayConfig = {
  type: "audience", bindToField: "all", scoringBarLocation: "bottom",
  allianceOrientation: "standard", mute: true, muteRandomizationResults: true,
  inspectionGroupDivision: false, fieldStyleTimer: true, overlay: false,
  overlayColor: "#00FF00", allianceSelectionStyle: "classic", awardsStyle: "overlay",
  dualDivisionRankingStyle: "sideBySide", rankingsFontSize: "larger",
  showMeetRankings: false, rankingsAllTeams: true,
};

module.exports = { breakLabels, ceremonyDefaults, validateCeremony, scheduled, displayConfig };
