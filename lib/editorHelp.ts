export const helpSections = {
  basics: ["start", "login", "library", "problems"],
  writing: ["source", "url", "youtube", "podcast", "length", "instructions", "count", "generate"],
  editing: ["article", "text", "photo", "withdraw"],
  publishing: ["linkedin", "tags", "publish"],
  featuring: ["featured", "home", "news"],
} as const;
export type HelpTopic = typeof helpSections[keyof typeof helpSections][number];

export const placementLinks = {
  home: "https://friending.com/#friending-newsroom",
  news: "https://friending.com/blog/",
} as const;
