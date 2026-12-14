export const helpSections = {
  basics: ["start", "login", "destination", "library", "problems"],
  writing: ["source", "url", "youtube", "podcast", "length", "instructions", "count", "generate"],
  editing: ["article", "text", "photo", "withdraw", "trash"],
  publishing: ["linkedin", "tags", "publish"],
  featuring: ["featured", "home", "news"],
} as const;
export type HelpTopic = typeof helpSections[keyof typeof helpSections][number];

export const placementLinks = {
  home: "https://friending.com/#friending-newsroom",
  news: "https://friending.com/blog/",
} as const;

export const attendeePlacementLinks = {
  home: "https://attendeematch.com/#news",
  news: "https://attendeematch.com/news",
} as const;
