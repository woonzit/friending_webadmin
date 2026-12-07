"use client";

import { useEffect, useState } from "react";
import { adminCall } from "./adminClient";
import { waitlistData, type Answer, type WaitlistAction, waitlistAction, waitlistBody } from "./waitlist";
import { storedSessionCommand, sessionCommandStorage, storeSessionCommand } from "./sessionCommandStorage";

export type Fields = Record<string, string>;
export type Mutation = "waitlist_area_save" | "waitlist_setting_save" | "waitlist_open" | "waitlist_announce" | "waitlist_message_send" | "waitlist_campaign_close";
export type Confirm = (action: Mutation, fields: Fields, title: string, copy: string, detail?: import("react").ReactNode) => void;
type SavedCommand = { operator: string; action: Mutation; fields: Fields; sentAt?: number };
export type Pending = SavedCommand & { sentAt: number };
export const STORAGE_KEY = "friending.waitlist.pending.v1";
const MUTATIONS: readonly string[] = ["waitlist_area_save", "waitlist_setting_save", "waitlist_open", "waitlist_announce", "waitlist_message_send", "waitlist_campaign_close"];
export function pendingTarget(command: Pick<Pending, "fields">) { return command.fields.area_key || command.fields.key; }
export function readPending(operator: string): Pending[] {
  const stored = storedSessionCommand(sessionCommandStorage(), STORAGE_KEY, value => {
    const commands = Array.isArray(value) ? value : [value];
    return commands.filter((c): c is SavedCommand => !!c && typeof c === "object" && c.operator === operator
      && waitlistAction(c.action) && MUTATIONS.includes(c.action) && c.fields && typeof c.fields === "object"
      && !!waitlistBody(c.action, c.fields));
  }) ?? [];
  const now = Date.now();
  const pending = stored.map(c => ({ ...c, sentAt: typeof c.sentAt === "number" && Number.isSafeInteger(c.sentAt)
    && c.sentAt > 0 && c.sentAt <= now ? c.sentAt : now }));
  // Give commands saved by older builds one full bridge timeout from their first recovery.
  if (pending.some((c, i) => c.sentAt !== stored[i].sentAt)) savePending(pending);
  return pending;
}
export function savePending(commands: Pending[]) {
  return storeSessionCommand(sessionCommandStorage(), STORAGE_KEY, commands.length ? commands : null);
}
export function useWaitlistRead<A extends WaitlistAction>(action: A, fields: Fields | null, revision: number,
  pollWhile?: (data: Answer<A>) => boolean) {
  const serialized = fields && JSON.stringify(fields);
  const identity = JSON.stringify([action, serialized, revision]);
  const [record, setRecord] = useState<{ identity: string; data: Answer<A> | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!serialized) return;
    const active = new AbortController();
    const { signal } = active;
    const body = JSON.parse(serialized);
    let timer: number | undefined;
    async function read() {
      const reply = await adminCall(action, body, signal);
      if (signal.aborted) return;
      const data = reply?.success === true ? waitlistData(action, reply.data) : null;
      setRecord({ identity, data, error: data === null ? String(reply?.error || "failed") : null });
      if (data && pollWhile?.(data)) timer = window.setTimeout(read, 30000);
    }
    void read();
    return () => { active.abort(); window.clearTimeout(timer); };
  }, [action, identity, serialized, pollWhile]);
  return record?.identity === identity ? record : { data: null, error: null };
}
