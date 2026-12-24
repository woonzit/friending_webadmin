import { DIDIT_ATTEMPT_ACTION, diditCapability, diditProxyAuthorized, normalizeDiditBody, normalizeDiditResponse } from "@/lib/diditAttempts";
import { parseUniqueJson } from "@/lib/uniqueJson";
import { normalizeIdentityBody, normalizeIdentityResponse } from "@/lib/identityVerification";
import { normalizeWaitlistProxyBody, normalizeWaitlistResponse } from "@/lib/waitlist";
import { NextRequest, NextResponse } from "next/server";
import { adminBridgeCoreTransportError } from "@/lib/adminBridge";
import { webadminErrorEnvelope } from "@/lib/webadminEnvelope";
import { ADMIN_MEMBERSHIP_UNCONFIRMED, classifyAdminMembership } from "@/lib/adminMembership";
import {
  adminGrantedVerificationLegacyReceiptRetryAuthorized,
  adminGrantedVerificationProxyCapabilityAuthorized,
  adminGrantedVerificationSelectedReadAuthorized,
  normalizeAdminGrantedVerificationProxyBody,
} from "@/lib/adminGrantedVerification";
import {
  normalizeAudienceVisibilityProxyBody,
  audienceVisibilityProxyCapabilityAuthorized,
} from "@/lib/audienceVisibilityAdmin";
import { normalizeAppearanceProxyBody } from "@/lib/appearanceRules";
import { normalizeFriendingStartPolicyProxyBody } from "@/lib/friendingStartPolicy";
import { normalizeLocationAccessPolicyProxyBody } from "@/lib/locationAccessPolicy";
import { normalizeModeCardsProxyBody } from "@/lib/modeCards";
import { normalizeMemberBirthdayLockProxyBody } from "@/lib/memberBirthdayLock";
import { normalizeUserModerationInsightProxyBody } from "@/lib/userModerationInsight";
import { normalizeRegistrationPlatformStatsProxyBody } from "@/lib/registrationStats";
import { normalizeMailDeliveryProxyBody, normalizeMailDeliveryResponse } from "@/lib/mailDelivery";
import {
  friendingGoProxyCapabilityAuthorized,
  normalizeFriendingGoProxyBody,
  normalizeFriendingGoRefusal,
  normalizeFriendingGoResponse,
} from "@/lib/friendinggo";
import { normalizeSectionTeasersProxyBody } from "@/lib/sectionTeasers";
import { datesAvailabilityWriteIsRetired } from "@/lib/datesAdmin";
import { datesExternalProxyCapabilityAuthorized, normalizeDatesExternalProxyBody } from "@/lib/datesExternalAdmin";
import { datesExternalResolutionAuthorized, normalizeDatesExternalResolutionProxyBody } from "@/lib/datesExternalModeration";
import { datesIntakeProxyCapabilityAuthorized, normalizeDatesIntakeProxyBody } from "@/lib/datesIntakeAdmin";
import { datesResearchProxyCapabilityAuthorized, normalizeDatesResearchProxyBody } from "@/lib/datesResearchProxy";
import { normalizeDatesEventIconsProxyBody } from "@/lib/datesEventIcons";
import { eventContentProxyAuthorized, normalizeEventContentBody } from "@/lib/datesEventContent";
import { normalizeDatesExternalPinsProxyBody } from "@/lib/datesExternalPins";
import { normalizeDatesTravelGateProxyBody } from "@/lib/datesTravelGate";
import { normalizeDatesLeaderboardProxyBody } from "@/lib/datesSuggestionLeaderboard";
import { normalizeDatesPlusLockProxyBody } from "@/lib/datesPlusLockEditor";
import {
  featureSwitchesProxyCapabilityAuthorized,
  normalizeFeatureSwitchesProxyBody,
} from "@/lib/featureSwitches";
import {
  normalizeProfileTextModerationProxyBody,
  profileTextModerationProxyCapabilityAuthorized,
} from "@/lib/profileTextModeration";
import {
  adminActionBodyLimit,
  adminActionTimeoutMs,
  adminPrincipalFrom,
  invalidatesAdminSession,
  isAdminActionAllowed,
  isAdminBridgeActionAuthorized,
} from "@/lib/adminActions";
import { ADMIN_GRANTED_VERIFICATION_CONTRACT_READY } from "@/lib/contractReadiness";
import { readBoundedText } from "@/lib/boundedStream";
import { coreCall, mergeCoreParams } from "@/lib/core";
import { withDatesAdminContract } from "@/lib/datesAdminContract";
import { isDatesAdminRoute, projectDatesAdminResponse } from "@/lib/datesAdminProjection";
import {
  normalizePersonaProxyBody,
  personaProxyCapabilityAuthorized,
} from "@/lib/personaAdmin";
import {
  normalizePersonaScreensProxyBody,
  personaScreensProxyCapabilityAuthorized,
} from "@/lib/personaScreens";
import { normalizeCannedTemplateProxyBody } from "@/lib/cannedTemplates";
import {
  normalizeOutboundMessagingProxyBody,
  normalizeOutboundMessagingResponse,
  outboundMessagingProxyCapabilityAuthorized,
} from "@/lib/outboundMessaging";
import { isTrustedAdminRequest } from "@/lib/requestGuard";
import { normalizeManagedSettingsProxyBody } from "@/lib/sectionAvailability";
import { readAdminSession } from "@/lib/session";
import {
  normalizeVerificationMethodProxyBody,
  verificationMethodProxyCapabilityAuthorized,
} from "@/lib/verificationMethod";
import {
  normalizeVerificationProxyBody,
  verificationProxyCapabilityAuthorized,
} from "@/lib/verificationAdmin";

export const dynamic = "force-dynamic";
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

function bridgeError(error: string, status: number) {
  return NextResponse.json(
    { success: false, status_code: status, error },
    { status, headers: NO_STORE_HEADERS },
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ action: string }> },
) {
  if (!isTrustedAdminRequest(request.headers)) {
    return bridgeError("bad-origin", 403);
  }
  // Exact membership of a closed set: no prefix, case-insensitive or normalised
  // matching, so a crafted segment cannot reach an action that is not listed.
  const { action } = await context.params;
  if (!isAdminActionAllowed(action)) {
    return bridgeError("not-found", 404);
  }
  const bodyLimit = adminActionBodyLimit(action);

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > bodyLimit) {
    return bridgeError("too-large", 413);
  }
  let session;
  try { session = await readAdminSession(); } catch {
    return bridgeError(ADMIN_MEMBERSHIP_UNCONFIRMED, 503);
  }
  if (!session) {
    return bridgeError("auth-required", 401);
  }

  // No cached grant: both reads and writes need a fresh, complete own-actor
  // proof. A failed check is not evidence of revocation and forwards nothing.
  let answer;
  try {
    answer = await coreCall("admin_me", { admin_email: session.email }, adminActionTimeoutMs("admin_me"),
      { signal: request.signal, membershipCheck: true });
  } catch {
    return bridgeError(ADMIN_MEMBERSHIP_UNCONFIRMED, 503);
  }
  const decision = classifyAdminMembership(answer, session.email, request.signal?.aborted === true);
  if (decision.kind === "revoked") return bridgeError("auth-required", 401);
  if (decision.kind !== "confirmed") return bridgeError(ADMIN_MEMBERSHIP_UNCONFIRMED, 503);
  const membership = { data: decision.membership };

  // Membership is not authorization: `viewer` is a deliberately read-only role,
  // and Core still runs several mutating handlers on its permissive actor gate.
  // The classification is exhaustive and an unclassified action is denied, so a
  // newly allow-listed action cannot silently become writable. This is a 403 on
  // purpose: the session is valid, so `adminClient` must not send the operator
  // back to /login.
  const principal = adminPrincipalFrom(membership.data);
  if (diditProxyAuthorized(action, membership.data) === false) return bridgeError("verification-capability-required", 403);
  if (eventContentProxyAuthorized(action, membership.data) === false) {
    return bridgeError("dates-admin-capability-required", 403);
  }
  if (datesExternalProxyCapabilityAuthorized(action, membership.data) === false) {
    return bridgeError("dates-admin-capability-required", 403);
  }
  // T-865 P2a: each intake route mirrors the one capability Core requires for it.
  if (datesIntakeProxyCapabilityAuthorized(action, membership.data) === false) {
    return bridgeError("dates-admin-capability-required", 403);
  }
  if (datesResearchProxyCapabilityAuthorized(action, membership.data) === false) {
    return bridgeError("dates-admin-capability-required", 403);
  }
  const legacyAdminGrantRetryAuthorized = ADMIN_GRANTED_VERIFICATION_CONTRACT_READY
    ? adminGrantedVerificationLegacyReceiptRetryAuthorized(action, membership.data)
    : null;
  const personaAuthorized = personaProxyCapabilityAuthorized(
    action,
    membership.data,
    ADMIN_GRANTED_VERIFICATION_CONTRACT_READY,
  );
  if (personaAuthorized === false && legacyAdminGrantRetryAuthorized !== true) {
    return bridgeError("persona-capability-required", 403);
  }
  const verificationAuthorized = verificationProxyCapabilityAuthorized(action, membership.data);
  if (verificationAuthorized === false && legacyAdminGrantRetryAuthorized !== true) {
    return bridgeError("verification-capability-required", 403);
  }
  const adminGrantedVerificationAuthorized = adminGrantedVerificationProxyCapabilityAuthorized(
    action,
    membership.data,
  );
  if (adminGrantedVerificationAuthorized === false) {
    return bridgeError("verification-capability-required", 403);
  }
  // T-617 §2.1: the method console's four actions are authorized ONLY by Core's
  // separate `admin_me.verification_method` sibling — never by the top-level
  // role, the legacy `verification` block or the retired `verification_forced` one.
  const verificationMethodAuthorized = verificationMethodProxyCapabilityAuthorized(action, membership.data);
  if (verificationMethodAuthorized === false) {
    return bridgeError("verification-capability-required", 403);
  }
  // The Persona screens console carries its own `admin_me` projection and its
  // own revision; it deliberately does not share the Persona receipt block or
  // the verification-method one, so it answers with its own refusal name.
  const personaScreensAuthorized = personaScreensProxyCapabilityAuthorized(action, membership.data);
  if (personaScreensAuthorized === false) {
    return bridgeError("persona-screens-capability-required", 403);
  }
  const audienceVisibilityAuthorized = audienceVisibilityProxyCapabilityAuthorized(action, membership.data);
  if (audienceVisibilityAuthorized === false) {
    return bridgeError("catalog-admin-capability-required", 403);
  }
  const profileTextModerationAuthorized = profileTextModerationProxyCapabilityAuthorized(action, membership.data);
  if (profileTextModerationAuthorized === false) {
    return bridgeError(action === "moderation_profile_text_list"
      ? "profile-text-moderation-read-required"
      : "profile-text-moderation-decision-required", 403);
  }
  const featureSwitchesAuthorized = featureSwitchesProxyCapabilityAuthorized(action, membership.data);
  if (featureSwitchesAuthorized === false) {
    return bridgeError(action === "feature_switches_get"
      ? "feature-switches-read-required"
      : "feature-switches-edit-required", 403);
  }
  // D-153: the five FriendingGO routes exist only while Core serves `admin_me.friendinggo` v1.
  if (friendingGoProxyCapabilityAuthorized(action, membership.data) === false) {
    return bridgeError("friendinggo-capability-required", 403);
  }
  // The four outbound-message routes follow Core's `admin_me.outbound_messaging` v1 block, never the role
  // alone: history reads need its history capability, the preview and the send its send capability. The
  // refusal is Core's own name for the missing capability.
  if (outboundMessagingProxyCapabilityAuthorized(action, membership.data) === false) {
    return bridgeError(action === "user_history" || action === "user_history_detail"
      ? "outbound-message-history-read-required"
      : "outbound-message-send-required", 403);
  }
  if (!isAdminBridgeActionAuthorized(
    action,
    principal,
    audienceVisibilityAuthorized,
    profileTextModerationAuthorized,
    featureSwitchesAuthorized,
  )) {
    return bridgeError("admin-write-required", 403);
  }

  let body: Record<string, unknown> = {};
  try {
    // Read only as far as the limit: a chunked body without a Content-Length is cancelled once it cannot fit.
    const raw = await readBoundedText(request.body, bodyLimit);
    if (raw === null) {
      return bridgeError("too-large", 413);
    }
    const parsed = raw ? (action === DIDIT_ATTEMPT_ACTION ? parseUniqueJson(raw) : JSON.parse(raw)) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return bridgeError("invalid-input", 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return bridgeError("invalid-input", 400);
  }

  if (datesAvailabilityWriteIsRetired(action, body)) {
    return bridgeError("invalid-input", 400);
  }

  const eventContentBody = normalizeEventContentBody(action, body);
  if (eventContentBody === null) return bridgeError("invalid-input", 400);
  if (eventContentBody !== undefined) body = eventContentBody;

  const externalBody = normalizeDatesExternalProxyBody(action, body);
  if (externalBody === null) return bridgeError("invalid-input", 400);
  if (externalBody !== undefined) body = externalBody;
  // An intake command travels as its closed shape or not at all.
  const intakeBody = normalizeDatesIntakeProxyBody(action, body);
  if (intakeBody === null) return bridgeError("invalid-input", 400);
  if (intakeBody !== undefined) body = intakeBody;
  const researchBody = normalizeDatesResearchProxyBody(action, body);
  if (researchBody === null) return bridgeError("invalid-input", 400);
  if (researchBody !== undefined) body = researchBody;
  // The icon catalogue read carries nothing; its save carries exactly the catalogue, the revision, the reason and the key.
  const eventIconsBody = normalizeDatesEventIconsProxyBody(action, body);
  if (eventIconsBody === null) return bridgeError("invalid-input", 400);
  if (eventIconsBody !== undefined) body = eventIconsBody;
  // The third-party pin catalogue likewise: nothing on the read, exactly the eleven types and the default colour on the save.
  const externalPinsBody = normalizeDatesExternalPinsProxyBody(action, body);
  if (externalPinsBody === null) return bridgeError("invalid-input", 400);
  if (externalPinsBody !== undefined) body = externalPinsBody;
  // A leaderboard setting is saved as its closed value: a switch, a scope, or a storefront map of them.
  const travelBody = normalizeDatesTravelGateProxyBody(action, body);
  if (travelBody === null) return bridgeError("invalid-input", 400);
  if (travelBody !== undefined) body = travelBody;
  const leaderboardBody = normalizeDatesLeaderboardProxyBody(action, body);
  if (leaderboardBody === null) return bridgeError("invalid-input", 400);
  if (leaderboardBody !== undefined) body = leaderboardBody;
  // A PLUS lock setting likewise: a switch, a number of active days, or a country map of them. The gate build is read-only here.
  const plusLockBody = normalizeDatesPlusLockProxyBody(action, body);
  if (plusLockBody === null) return bridgeError("invalid-input", 400);
  if (plusLockBody !== undefined) body = plusLockBody;
  const externalResolution = normalizeDatesExternalResolutionProxyBody(action, body);
  if (externalResolution === null) return bridgeError("invalid-input", 400);
  if (externalResolution !== undefined && !datesExternalResolutionAuthorized(membership.data)) {
    return bridgeError("dates-admin-capability-required", 403);
  }

  const normalizedPersonaBody = normalizePersonaProxyBody(action, body);
  if (normalizedPersonaBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedPersonaBody !== undefined) body = normalizedPersonaBody;

  const normalizedCannedBody = normalizeCannedTemplateProxyBody(action, body);
  if (normalizedCannedBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedCannedBody !== undefined) body = normalizedCannedBody;

  const normalizedOutboundBody = normalizeOutboundMessagingProxyBody(action, body);
  if (normalizedOutboundBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedOutboundBody !== undefined) body = normalizedOutboundBody;

  const normalizedManagedSettingsBody = normalizeManagedSettingsProxyBody(action, body);
  if (normalizedManagedSettingsBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedManagedSettingsBody !== undefined) body = normalizedManagedSettingsBody;

  // `draft_json` travels as the canonical JSON string of exactly `{global,
  // overrides, waiting_room_copy}` (contract v1) or those plus `gate_mode`
  // (contract v2, D-151); anything the strict parser refuses is answered here
  // rather than forwarded.
  const normalizedVerificationMethodBody = normalizeVerificationMethodProxyBody(action, body);
  if (normalizedVerificationMethodBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedVerificationMethodBody !== undefined) body = normalizedVerificationMethodBody;

  // `document` travels as the canonical JSON string of exactly `{copy_default}`;
  // anything the strict parser refuses is answered here rather than forwarded.
  const normalizedPersonaScreensBody = normalizePersonaScreensProxyBody(action, body);
  if (normalizedPersonaScreensBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedPersonaScreensBody !== undefined) body = normalizedPersonaScreensBody;

  const normalizedVerificationBody = normalizeVerificationProxyBody(
    action,
    body,
    ADMIN_GRANTED_VERIFICATION_CONTRACT_READY,
  );
  if (normalizedVerificationBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedVerificationBody?.admin_granted_verification_contract_version === 1
    && !adminGrantedVerificationSelectedReadAuthorized(membership.data)) {
    return bridgeError("verification-capability-required", 403);
  }
  if (normalizedVerificationBody !== undefined) body = normalizedVerificationBody;

  const normalizedAdminGrantedVerificationBody = normalizeAdminGrantedVerificationProxyBody(action, body);
  if (normalizedAdminGrantedVerificationBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedAdminGrantedVerificationBody !== undefined) body = normalizedAdminGrantedVerificationBody;

  const normalizedAudienceVisibilityBody = normalizeAudienceVisibilityProxyBody(action, body);
  if (normalizedAudienceVisibilityBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedAudienceVisibilityBody !== undefined) body = normalizedAudienceVisibilityBody;

  const normalizedProfileTextModerationBody = normalizeProfileTextModerationProxyBody(action, body);
  if (normalizedProfileTextModerationBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedProfileTextModerationBody !== undefined) body = normalizedProfileTextModerationBody;

  const normalizedFeatureSwitchesBody = normalizeFeatureSwitchesProxyBody(action, body);
  if (normalizedFeatureSwitchesBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedFeatureSwitchesBody !== undefined) body = normalizedFeatureSwitchesBody;

  // Appearance rules travel as one strict fourteen-key document; anything the
  // contract does not list is refused here rather than forwarded for Core to
  // reject, and the nested rule is JSON-encoded into one form field by coreCall.
  const normalizedAppearanceBody = normalizeAppearanceProxyBody(action, body);
  if (normalizedAppearanceBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedAppearanceBody !== undefined) body = normalizedAppearanceBody;

  // Mode cards travel as one strict command whose `cards` object carries
  // exactly the two cards and exactly four keys each; `coreCall` JSON-encodes
  // it into one form field. Refused here rather than forwarded, so an
  // undeclared field never reaches Core at all.
  const normalizedModeCardsBody = normalizeModeCardsProxyBody(action, body);
  if (normalizedModeCardsBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedModeCardsBody !== undefined) body = normalizedModeCardsBody;

  // Section teasers travel as one strict command whose `sections` object
  // carries exactly the two sections and exactly three keys each, plus the
  // bounded `audit_reason`; `coreCall` JSON-encodes `sections` into one form
  // field. Refused here rather than forwarded, so an undeclared field never
  // reaches Core at all.
  const normalizedSectionTeasersBody = normalizeSectionTeasersProxyBody(action, body);
  if (normalizedSectionTeasersBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedSectionTeasersBody !== undefined) body = normalizedSectionTeasersBody;

  // The location access policy read carries nothing, and its save carries
  // exactly the expected revision and the three candidate keys; `coreCall`
  // JSON-encodes `configuration` into one form field.
  const normalizedLocationAccessBody = normalizeLocationAccessPolicyProxyBody(action, body);
  if (normalizedLocationAccessBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedLocationAccessBody !== undefined) body = normalizedLocationAccessBody;

  // The Friending Start setting likewise: nothing on the read, exactly the
  // expected revision and the three candidate keys on the save - and never
  // both methods off, which Core would refuse.
  const normalizedFriendingStartBody = normalizeFriendingStartPolicyProxyBody(action, body);
  if (normalizedFriendingStartBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedFriendingStartBody !== undefined) body = normalizedFriendingStartBody;

  // The member reset accepts only its contract, positive uid and UUIDv4
  // receipt identity. Core remains the authority for membership and lock state.
  const normalizedBirthdayLockBody = normalizeMemberBirthdayLockProxyBody(action, body);
  if (normalizedBirthdayLockBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedBirthdayLockBody !== undefined) body = normalizedBirthdayLockBody;

  // The moderation insight reads sign-in addresses: forward exactly the one
  // canonical uid Core reads, nothing else.
  const normalizedInsightBody = normalizeUserModerationInsightProxyBody(action, body);
  if (normalizedInsightBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedInsightBody !== undefined) body = normalizedInsightBody;

  // The registration statistics take one closed range (30 or 90 days) and nothing else.
  const normalizedRegistrationStatsBody = normalizeRegistrationPlatformStatsProxyBody(action, body);
  if (normalizedRegistrationStatsBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (normalizedRegistrationStatsBody !== undefined) body = normalizedRegistrationStatsBody;

  // Email delivery takes exactly its five closed filters; Core receives the defaults of the
  // optional three left out, and its answer is checked against the same filters below.
  const identityBody = normalizeIdentityBody(action, body);
  if (identityBody === null) return bridgeError("invalid-input", 400);
  if (identityBody !== undefined) body = identityBody;
  const diditBody = normalizeDiditBody(action, body);
  if (diditBody === null) return bridgeError("invalid-input", 400);
  if (diditBody !== undefined) body = diditBody;

  const mailDeliveryBody = normalizeMailDeliveryProxyBody(action, body);
  if (mailDeliveryBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (mailDeliveryBody !== undefined) body = mailDeliveryBody;

  const waitlistFields = normalizeWaitlistProxyBody(action, body);
  if (waitlistFields === null) return bridgeError("invalid-input", 400);
  if (waitlistFields !== undefined) body = waitlistFields;

  // FriendingGO travels as each route's closed, canonical fields and `contract_version=1`; Core refuses
  // any other field, so nothing else is forwarded, and `export` never travels from here.
  const friendingGoBody = normalizeFriendingGoProxyBody(action, body);
  if (friendingGoBody === null) {
    return bridgeError("invalid-input", 400);
  }
  if (friendingGoBody !== undefined) body = friendingGoBody;

  // The browser body is untrusted: reserved names are stripped from it before
  // the server-owned actor identity is applied, so `admin_email` no longer
  // depends on the order of an object literal to stay authoritative.
  if (request.signal?.aborted) return bridgeError(ADMIN_MEMBERSHIP_UNCONFIRMED, 503);
  // A browser `admin_me` asks Core exactly what the membership check above has just asked it - `admin_email`
  // and nothing else - so that check's confirmed answer is the reply, as it is: forwarding the question again
  // only cost a second, identical Core call. Revoked and unconfirmed answers were already refused above, as
  // before. A body that asks for anything more is refused rather than silently ignored.
  if (action === "admin_me") {
    if (Object.keys(body).length > 0) return bridgeError("invalid-input", 400);
    return NextResponse.json(decision.membership, { status: 200, headers: NO_STORE_HEADERS });
  }
  const result = await coreCall(
    action,
    // D-143: the Admin intake contract selector goes with every Dates Admin request. It is added to the merged
    // parameters, after the browser's body and the actor, so it is server-owned like them.
    withDatesAdminContract(action, mergeCoreParams(body, { admin_email: session.email })),
    adminActionTimeoutMs(action),
    { signal: request.signal, strictResponse: true, uniqueJson: action === DIDIT_ATTEMPT_ACTION },
  );
  // The action may already have run. This is an unknown outcome, not the
  // definite pre-forward membership refusal used above.
  if (request.signal?.aborted) return bridgeError("core-timeout", 504);
  const transportError = adminBridgeCoreTransportError(result.status, result.data);
  if (transportError) {
    return bridgeError(transportError.error, transportError.status_code);
  }
  // A 5xx SUCCESS or malformed body is unknown, not feature success. Preserve
  // complete named Core refusal envelopes at their actual logical status:
  // existing feature classifiers, not membership, own their settlement.
  if (identityBody !== undefined) {
    const projected = normalizeIdentityResponse(result.data, result.status);
    if (!projected) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(projected, { status: projected.success ? 200 : Number(projected.status_code), headers: NO_STORE_HEADERS });
  }
  if (diditBody !== undefined) {
    const projected = normalizeDiditResponse(result.data, result.status, diditBody, diditCapability(membership.data.didit_attempts));
    if (!projected) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(projected, { status: projected.success ? 200 : Number(projected.status_code), headers: NO_STORE_HEADERS });
  }
  const namedRefusal = webadminErrorEnvelope(result.data) ?? webadminErrorEnvelope(result.data, "required");
  if (result.status >= 500 && namedRefusal?.status_code !== result.status) return bridgeError("invalid-core-response", 502);
  const coreError = (result.data as Record<string, unknown> | null)?.error;
  if (invalidatesAdminSession(result.status, coreError)) {
    // A feature reply can race a revocation, but an unknown/service 401 is
    // still not a definite membership denial. It must not force logout.
    return classifyAdminMembership(result, session.email, request.signal?.aborted === true).kind === "revoked"
      ? bridgeError("auth-required", 401)
      : bridgeError("invalid-core-response", 502);
  }
  if (result.data === null) return bridgeError("core-unavailable", result.status || 502);
  if (waitlistFields !== undefined) {
    const answer = normalizeWaitlistResponse(action, result.data, result.status, waitlistFields, principal.role !== "owner" && principal.role !== "admin");
    if (!answer) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(answer, { status: result.status, headers: NO_STORE_HEADERS });
  }
  if (mailDeliveryBody !== undefined && (result.data as Record<string, unknown>).success === true) {
    // The browser receives only the parsed answer for the filters it asked, never Core's raw body.
    // A success that does not parse in full is not forwarded, nor one that would show a read-only
    // viewer unmasked addresses. A named refusal travels on unchanged below.
    const projected = result.status === 200
      ? normalizeMailDeliveryResponse(result.data, mailDeliveryBody, { viewer: principal.role !== "owner" && principal.role !== "admin" })
      : null;
    if (!projected) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(projected, { status: 200, headers: NO_STORE_HEADERS });
  }
  if (friendingGoBody !== undefined && (result.data as Record<string, unknown>).success === true) {
    // As for Email delivery: only the parsed answer to the request that was forwarded, never Core's raw
    // body, and never an address or a phone number for an operator without a write role. A named
    // refusal (with its receipt and counts) travels on unchanged below.
    const projected = result.status === 200
      ? normalizeFriendingGoResponse(action, result.data, friendingGoBody, { viewer: principal.role !== "owner" && principal.role !== "admin" })
      : null;
    if (!projected) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(projected, { status: 200, headers: NO_STORE_HEADERS });
  }
  if (friendingGoBody !== undefined) {
    // A refusal, too, travels only as a known name at its status with the documented data fields.
    const refusal = normalizeFriendingGoRefusal(result.data, result.status);
    if (!refusal) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(refusal, { status: result.status, headers: NO_STORE_HEADERS });
  }
  if (normalizedOutboundBody !== undefined) {
    // Outbound messaging: only the parsed answer to the request that was forwarded (closed fields, the
    // detail's body hash-checked), or a known refusal at its contract status; never Core's raw body, so
    // no address, phone number, token or provider identifier can reach the browser. Anything else is
    // unknown, which a pending send keeps.
    const projected = await normalizeOutboundMessagingResponse(action, result.data, normalizedOutboundBody);
    if (!projected) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(projected.body, { status: result.status || 502, headers: NO_STORE_HEADERS });
  }
  if (isDatesAdminRoute(action)) {
    // The browser never receives a raw Core body of a Dates route: only the fields this console names. A key on the
    // deny-list is dropped and reported by name (never by value) from the projection; the page is not failed for it.
    const projected = projectDatesAdminResponse(action, result.data, body);
    if (projected === undefined) return bridgeError("invalid-core-response", 502);
    return NextResponse.json(projected, { status: result.status || 502, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json(
    result.data,
    { status: result.status || 502, headers: NO_STORE_HEADERS },
  );
}
