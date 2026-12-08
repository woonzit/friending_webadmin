/**
 * Closed route and section catalogue for the operator-facing admin help.
 *
 * The catalogue deliberately contains no prose. User-visible copy stays in the
 * two locale files, while this module makes page coverage and section coverage
 * executable: adding a screen without adding a help entry fails the focused
 * regression test instead of silently rendering a generic guide.
 *
 * Coverage is not the same as reachability, and until T-566 this module only
 * knew about the first. `ADMIN_HELP_PAGES` is a census of route FILES, so a
 * screen that exists on disk but refuses to render — `notFound()` behind a
 * dormant contract switch — kept a complete guide, and a panel behind such a
 * switch kept a complete section. The catalogue stays complete, because the
 * census is what stops a new screen shipping undocumented; what changes is that
 * an entry now declares the SAME readiness its target checks, and the dialog
 * withholds a guide, or a section, whose surface is not there.
 *
 * The readiness comes from the two sources the routes themselves use and from
 * nowhere else: the build constants in `lib/contractReadiness`, and the
 * Core-projected `admin_me` booleans the dashboard layout already computes for
 * the navigation. This module invents no third opinion about what is live.
 */

import {
  ADMIN_GRANTED_VERIFICATION_CONTRACT_READY,
  FEATURE_SWITCHES_CONTRACT_READY,
  PERSONA_START_EDITOR_VISIBLE,
  PROFILE_TEXT_MODERATION_CONTRACT_READY,
} from "@/lib/contractReadiness";

/**
 * The per-operator console readiness Core projects through `admin_me`. The
 * dashboard layout already computes exactly these five for the sidebar; Help
 * receives the same values rather than re-deriving them, so a guide and its
 * navigation entry can never disagree about whether a screen exists.
 */
export type AdminHelpConsoleReadiness = {
  personaConsoleReady: boolean;
  verificationConsoleReady: boolean;
  diditAttemptsReady?: boolean;
  newsroomReady?: boolean;
  audienceVisibilityConsoleReady: boolean;
  profileTextModerationConsoleReady: boolean;
  /** D-153: Core's `admin_me.friendinggo` block; the three FriendingGO screens refuse to render without it. */
  friendingGoConsoleReady: boolean;
};

type AdminHelpConsoleReadyKey = keyof AdminHelpConsoleReadiness;

type AdminHelpPage = {
  key: string;
  route: string;
  sections: readonly string[];
  /**
   * Build-constant gate of the target route, mirroring the constant that route
   * passes to its own `notFound()`. Absent means the route is ungated.
   */
  ready?: boolean;
  /**
   * Core-projected gate of the target route, naming the same `admin_me` boolean
   * that route passes to its own `notFound()`.
   */
  consoleReady?: AdminHelpConsoleReadyKey;
  /**
   * Build-constant gates of individual PANELS on an otherwise reachable page,
   * mirroring the condition the page renders that panel behind. A section whose
   * gate is false is withheld; its copy stays in both locale files so flipping
   * the constant restores the guide with the panel.
   */
  sectionReady?: Readonly<Record<string, boolean>>;
  matches: (pathname: string) => boolean;
};

function exact(path: string): (pathname: string) => boolean {
  return (pathname) => pathname === path;
}

function dynamic(parent: string): (pathname: string) => boolean {
  const escaped = parent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}/[^/]+$`);
  return (pathname) => pattern.test(pathname);
}

export const ADMIN_HELP_PAGES = [
  { key: "waitlist", route: "/waitlist", sections: ["areas", "contact", "launch"], matches: exact("/waitlist") },
  { key: "identityChecks", route: "/verification/identity-checks", sections: ["attempts"],
    consoleReady: "diditAttemptsReady", matches: exact("/verification/identity-checks") },
  {
    key: "overview",
    route: "/",
    // P-092: the self-loading registrations-by-platform panel under the signup metrics.
    sections: ["metrics", "signupMetrics", "registrations", "quickActions", "recentAudit"],
    matches: exact("/"),
  },
  {
    key: "users",
    route: "/users",
    sections: ["filters", "membershipSummary", "results"],
    matches: exact("/users"),
  },
  {
    key: "userDetail",
    route: "/users/[uid]",
    sections: [
      "identity",
      "albums",
      "membership",
      // Support procedure for a member whose still-renewing Apple subscription cannot follow
      // them to a re-registered account; documented beside the panel whose controls it uses.
      "membershipRestore",
      "verificationGrant",
      "adminGrantedVerification",
      "audienceVisibility",
      "moderation",
      "productPopup",
      "outboundAvailability",
      "outboundPreview",
      "outboundContent",
      "outboundConfirmation",
      "outboundResults",
      "outboundHistory",
      "outboundPrivacy",
      "pushChannels",
      "profileCopy",
      "profileAnswers",
      "accountFacts",
      "locationFacts",
      "profileFacts",
      "gallery",
      "interests",
    ],
    // Admin-granted verification is the sole build-gated panel on this page,
    // and its guide follows the same T-125/T-219 constant.
    //
    // The always-mounted audience-visibility panel still calls `admin_me`
    // itself and returns `null` when Core does not project
    // `audience_visibility_member_detail` to the current operator. That runtime
    // decision happens after the panel's own round trip, so the section is
    // documented with copy that names the Core gate rather than a catalogue
    // value that would be a guess.
    sectionReady: {
      adminGrantedVerification: ADMIN_GRANTED_VERIFICATION_CONTRACT_READY,
    },
    matches: dynamic("/users"),
  },
  {
    key: "membership",
    route: "/membership",
    // P-058: who may change the plan, and why a plan marked ready is owner-only.
    sections: ["editAccess", "rollout", "benefits", "limits", "preview", "products", "readiness"],
    matches: exact("/membership"),
  },
  {
    key: "photoModeration",
    route: "/photo-moderation",
    sections: ["queueScopes", "reviewCards", "imageEditing", "approve", "reject"],
    matches: exact("/photo-moderation"),
  },
  {
    key: "reportedContentQueue",
    route: "/reported-content",
    sections: ["filters", "queue", "safeProjection", "capabilities", "pagination"],
    matches: exact("/reported-content"),
  },
  {
    key: "reportedContentDetail",
    route: "/reported-content/[reportId]",
    sections: ["identities", "reportedMaterial", "decision", "conflictRetry", "resolution", "boundaries"],
    matches: dynamic("/reported-content"),
  },
  {
    key: "intoTagModeration",
    route: "/into-tag-moderation",
    sections: ["queueTabs", "rowFacts", "verdicts", "bulkDecisions", "memberCreation", "receiptConflict"],
    matches: exact("/into-tag-moderation"),
  },
  {
    key: "profileTextModeration",
    route: "/text-moderation",
    sections: [
      "readiness",
      "queue",
      "safeProjection",
      "decisions",
      "concurrency",
      "conflicts",
      "privacy",
      "noBulk",
    ],
    ready: PROFILE_TEXT_MODERATION_CONTRACT_READY,
    consoleReady: "profileTextModerationConsoleReady",
    matches: exact("/text-moderation"),
  },
  {
    key: "profileVerificationQueue",
    route: "/profile-verification",
    sections: ["statusFilter", "caseQueue", "caseMetadata", "configurationLink"],
    matches: exact("/profile-verification"),
  },
  {
    key: "profileVerificationDetail",
    route: "/profile-verification/[caseId]",
    // T-863 S11 (D-135): the whole-set review of a gesture photo case.
    sections: ["member", "case", "lease", "evidence", "photoSet", "challenge", "decisions", "history"],
    matches: dynamic("/profile-verification"),
  },
  {
    key: "verification",
    route: "/verification",
    sections: [
      "overview",
      "methodsAndLevels",
      "scopePrecedence",
      "scopeEditing",
      "featureMatrix",
      "gateMessages",
      "badges",
      "simulator",
      "teamGrant",
      "forcedWaitingRoom",
      // T-863 S11 (D-135): the gesture photo selfie and its rollout precondition.
      "photoMethod",
      "conflictsAndRetry",
      "privacyAndAudit",
    ],
    consoleReady: "verificationConsoleReady",
    matches: exact("/verification"),
  },
  {
    key: "persona",
    route: "/persona",
    sections: [
      "readiness",
      "memberLookup",
      "syntheticMarker",
      "forceVerify",
      "screenCopy",
      "startConfig",
      "preview",
      "uncertainResponses",
    ],
    consoleReady: "personaConsoleReady",
    sectionReady: {
      startConfig: PERSONA_START_EDITOR_VISIBLE,
      preview: PERSONA_START_EDITOR_VISIBLE,
    },
    matches: exact("/persona"),
  },
  {
    key: "cannedTemplates",
    route: "/canned-templates",
    sections: [
      "channels",
      "listSearch",
      "editor",
      "canonicalPreview",
      "revisionReceipts",
      "deleteBoundary",
    ],
    matches: exact("/canned-templates"),
  },
  {
    key: "profileLocation",
    route: "/profile-location",
    sections: ["globalPolicy", "countryOverride", "currentOverrides"],
    matches: exact("/profile-location"),
  },
  {
    key: "datesActivities",
    route: "/dates",
    sections: ["navigation", "filters", "advancedFilters", "results"],
    matches: exact("/dates"),
  },
  {
    key: "datesConfiguration",
    route: "/dates/configuration",
    sections: ["runtimeSettings", "activityTypes", "suggestionLeaderboard", "eventIcons", "externalPins", "reportReasons"],
    matches: exact("/dates/configuration"),
  },
  {
    key: "datesExternalList",
    route: "/dates/external",
    // T-865 P2a: "Draft from source" is offered on the list and on the intake queue.
    // D-149 adds the reviewed mark, the research quick view and the review counts.
    sections: ["filters", "results", "draftFromSource", "review"],
    matches: exact("/dates/external"),
  },
  {
    key: "datesExternalNew",
    route: "/dates/external/new",
    sections: ["facts", "venue", "publication"],
    matches: exact("/dates/external/new"),
  },
  {
    key: "datesExternalDetail",
    route: "/dates/external/[externalId]",
    // D-149 adds the review / corrections / removal topic and the AI re-research.
    sections: ["provenance", "changes", "commands", "review", "recheck"],
    matches: dynamic("/dates/external"),
  },
  {
    // D-149 W4: members' corrections of published external events.
    key: "datesCorrections",
    route: "/dates/corrections",
    sections: ["queue", "approve", "reject"],
    matches: exact("/dates/corrections"),
  },
  {
    key: "datesIntakeQueue",
    route: "/dates/intakes",
    sections: ["draftFromSource", "queue", "holds", "researchBatch"],
    matches: exact("/dates/intakes"),
  },
  {
    key: "datesIntakeDetail",
    route: "/dates/intakes/[intakeId]",
    sections: ["status", "inputs", "evidence", "editor", "reject"],
    matches: dynamic("/dates/intakes"),
  },
  {
    key: "datesResearch",
    route: "/dates/research",
    sections: ["defaults", "cities", "sources", "runs", "commands"],
    matches: exact("/dates/research"),
  },
  {
    // Research follow-ups (owner request 2026-11-03): what the research AI could not check, for a manual look-up.
    key: "datesResearchFollowups",
    route: "/dates/research/followups",
    sections: ["filters", "rows", "states"],
    matches: exact("/dates/research/followups"),
  },
  {
    key: "datesAiUsage",
    route: "/dates/ai-usage",
    sections: ["budget", "breakdown"],
    matches: exact("/dates/ai-usage"),
  },
  {
    key: "datesModeration",
    route: "/dates/moderation",
    sections: ["navigation", "filters", "caseQueue"],
    matches: exact("/dates/moderation"),
  },
  {
    key: "datesModerationDetail",
    route: "/dates/moderation/[caseId]",
    sections: [
      "overview",
      "claim",
      // Host moderation v1: what the event's host was shown of the case and decided. The panel renders only when Core
      // serves the host's side of the case, which the page learns from the body it reads; the topic stays in the guide.
      "hostReview",
      "reports",
      "evidence",
      "trailEvidence",
      "notesEscalation",
      "resolution",
      "legalHold",
      "history",
    ],
    matches: dynamic("/dates/moderation"),
  },
  {
    key: "datesActivityDetail",
    route: "/dates/[activityId]",
    sections: [
      // The "Content & signals" panel is the first panel of the page. It renders only for an operator
      // who holds the evidence-read capability, which the panel decides from the principal it is
      // given; the section names that gate in its copy, as no catalogue value can express it.
      "contentSignals",
      "overview",
      "operationalHistory",
      "publicFields",
      "exactLocation",
      "commands",
      "hostTransfer",
      "moderationCases",
      "membershipsChats",
      "boundedHistory",
    ],
    matches: dynamic("/dates"),
  },
  {
    key: "appearance",
    route: "/appearance",
    sections: [
      "rules",
      "targeting",
      "window",
      "landing",
      "landingButtons",
      "landingFooter",
      "landingQr",
      "hero",
      "palette",
      "mapSearch",
      "testPreview",
      "modeSwitcher",
      "saving",
    ],
    matches: exact("/appearance"),
  },
  {
    key: "landing",
    route: "/landing",
    sections: [
      "fallback",
      "targeting",
      "responsiveMedia",
      "videoPosters",
      "gradient",
      "loginCard",
      "priorityLifecycle",
    ],
    matches: exact("/landing"),
  },
  {
    key: "signupOptions",
    route: "/signup-options",
    sections: [
      "systemQuestions",
      "selectionLimits",
      "pageLayout",
      "questionPalette",
      "draftSaving",
      "answersElsewhere",
    ],
    matches: exact("/signup-options"),
  },
  {
    key: "signupPhotos",
    route: "/signup-photos",
    sections: ["photoGrid", "moderationNotice", "avatarScreen", "tipCards"],
    matches: exact("/signup-photos"),
  },
  {
    key: "audienceVisibility",
    route: "/audience-visibility",
    sections: [
      "readiness",
      "groups",
      "protectedGroups",
      "customRules",
      "retirement",
      "intents",
      "memberProjection",
      "conflicts",
    ],
    consoleReady: "audienceVisibilityConsoleReady",
    matches: exact("/audience-visibility"),
  },
  {
    key: "profileFields",
    route: "/profile-fields",
    sections: ["sectionLayout", "catalogSearch", "fieldEditor", "answerOptions", "audience", "archiveBehavior"],
    matches: exact("/profile-fields"),
  },
  {
    key: "profilePresentation",
    route: "/profile-presentation",
    sections: ["draftToolbar", "highlights", "moreAbout", "unusedSources", "preview"],
    matches: exact("/profile-presentation"),
  },
  {
    key: "profileTags",
    route: "/profile-tags",
    sections: ["catalogTabs", "catalogRules", "groupsItems", "moderationState", "audience", "preview"],
    matches: exact("/profile-tags"),
  },
  {
    key: "icebreakers",
    route: "/icebreakers",
    sections: ["search", "promptEditor", "placementAudience", "archiveBehavior"],
    matches: exact("/icebreakers"),
  },
  {
    key: "footprints",
    route: "/footprints",
    sections: ["limits", "featureSwitchesPointer", "badges", "twoSidedAudience", "memberOverride", "reports", "archiveBehavior"],
    // `app/(dashboard)/footprints/page.tsx:282` renders the Configuration
    // pointer only while the T-126/T-218b switch is on.
    sectionReady: { featureSwitchesPointer: FEATURE_SWITCHES_CONTRACT_READY },
    matches: exact("/footprints"),
  },
  {
    key: "pinger",
    route: "/pinger",
    sections: ["runtime", "icons", "copy", "audit"],
    matches: exact("/pinger"),
  },
  {
    key: "inviteConfiguration",
    route: "/invite-configuration",
    sections: ["globalFallback", "deliveryModes", "templates", "storefrontOverrides", "inviteResults"],
    matches: exact("/invite-configuration"),
  },
  {
    key: "support",
    route: "/support",
    sections: ["threadList", "conversation", "clientContext", "attachments", "reply"],
    matches: exact("/support"),
  },
  {
    // Freelove port 2026-11-02: read-only; the filters, the summary with its domain table, and the list.
    key: "mailDelivery",
    route: "/mail-delivery",
    sections: ["filters", "summary", "list"],
    matches: exact("/mail-delivery"),
  },
  {
    key: "woonz",
    route: "/woonz",
    sections: ["traffic", "sources", "subscribers"],
    matches: exact("/woonz"),
  },
  {key: "newsroom", route: "/newsroom", sections: ["articles", "featured"], consoleReady: "newsroomReady", matches: exact("/newsroom")},
  {
    key: "siteAnalytics",
    route: "/site-analytics",
    sections: ["traffic", "funnel", "journeys"],
    matches: exact("/site-analytics"),
  },
  {
    // D-153: FriendingGO preorder sign-ups, the email composer and the campaigns sent, three route tabs.
    key: "friendingGoPreorders",
    route: "/friendinggo",
    sections: ["totalsFilters", "list", "selection", "statusChanges", "export"],
    consoleReady: "friendingGoConsoleReady",
    matches: exact("/friendinggo"),
  },
  {
    key: "friendingGoEmail",
    route: "/friendinggo/email",
    sections: ["composer", "audience", "preview", "testDrafts", "send", "uncertain"],
    consoleReady: "friendingGoConsoleReady",
    matches: exact("/friendinggo/email"),
  },
  {
    key: "friendingGoSent",
    route: "/friendinggo/sent",
    sections: ["campaigns", "detail"],
    consoleReady: "friendingGoConsoleReady",
    matches: exact("/friendinggo/sent"),
  },
  {
    key: "helpCms",
    route: "/help-cms",
    sections: ["articleEditor", "metadata", "languages", "contentBlocks", "categories", "articleList", "publishing"],
    matches: exact("/help-cms"),
  },
  {
    key: "configuration",
    route: "/configuration",
    sections: [
      "productControls",
      // The section-availability card at the top of this page, and D-120's
      // soft-off teaser inside it, which is the one control here that changes
      // what a member sees while the section stays refused server-side.
      "sectionAvailability",
      "sectionTeasers",
      "featureSwitches",
      // One card, one save: sign-in methods, and the allowed phone countries
      // with their number formats (D-049).
      "authPolicy",
      "phoneCountries",
      "session",
      "appearance",
      "pushDelivery",
      "publicLinks",
      "presence",
      // P-073: the location access panel, with its own revision and save.
      "locationAccess",
      // The Friending Start methods (radar, touch): its own revision and save too.
      "friendingStart",
      // P-091: the new-member welcome message, saved on its own.
      "welcomeMessage",
      "verificationFlow",
      // T-863 S11 (D-135): the gesture catalogue and photo wording inside the same panel.
      "photoCatalogue",
      "safetyBoundary",
    ],
    // `app/(dashboard)/configuration/page.tsx:348` renders the panel only while
    // the T-126/T-218b switch is on.
    sectionReady: { featureSwitches: FEATURE_SWITCHES_CONTRACT_READY },
    matches: exact("/configuration"),
  },
  {
    key: "appReview",
    route: "/app-review",
    sections: ["identity", "control", "counts", "checks", "reset", "interpretation"],
    matches: exact("/app-review"),
  },
  {
    key: "admins",
    route: "/admins",
    sections: ["addAdmin", "roles", "activeAccess", "ownerBoundary"],
    matches: exact("/admins"),
  },
  {
    key: "audit",
    route: "/audit",
    sections: ["navigation", "eventRows", "safeDetails"],
    matches: exact("/audit"),
  },
] as const satisfies readonly AdminHelpPage[];

/**
 * Retired route files that only `redirect()` to a live screen (D-052/T-468).
 * They keep a place in the route census, but not a guide of their own: a guide
 * for a screen nobody can render is dead copy the census would otherwise force
 * everyone to maintain. Their path resolves to the destination's guide.
 */
export const ADMIN_HELP_REDIRECTS = [
  { route: "/heroes", destination: "/appearance" },
  { route: "/app-landing", destination: "/appearance" },
] as const;

/**
 * The catalogue lookup: which entry DOCUMENTS this route, regardless of whether
 * the route currently renders. This is the coverage question, and it is what
 * the route census asserts against the filesystem. A retired redirect route
 * resolves here, before the readiness check, so the destination's own gates
 * still decide whether its guide is shown.
 */
export function adminHelpPageForPath(pathname: string): AdminHelpPage | null {
  const resolved = ADMIN_HELP_REDIRECTS.find((entry) => entry.route === pathname)?.destination ?? pathname;
  return ADMIN_HELP_PAGES.find((page) => page.matches(resolved)) ?? null;
}

/** Fail-closed: an undeclared gate is open, a declared one must be satisfied. */
function adminHelpPageReachable(
  page: AdminHelpPage,
  readiness: AdminHelpConsoleReadiness,
): boolean {
  return page.ready !== false
    && (page.consoleReady === undefined || readiness[page.consoleReady] === true);
}

/**
 * What the dialog may show: the entry for this route, or `null` when its target
 * refuses to render. `null` is the same state an unknown path produces, so the
 * dialog falls back to its existing "no guide for this screen" copy rather than
 * describing a screen the operator cannot be looking at.
 */
export function adminHelpGuideForPath(
  pathname: string,
  readiness: AdminHelpConsoleReadiness,
): AdminHelpPage | null {
  const page = adminHelpPageForPath(pathname);
  return page && adminHelpPageReachable(page, readiness) ? page : null;
}

/** The sections whose panel is actually on the page. */
export function adminHelpSections(page: AdminHelpPage): readonly string[] {
  const gates = page.sectionReady;
  return gates ? page.sections.filter((section) => gates[section] !== false) : page.sections;
}
