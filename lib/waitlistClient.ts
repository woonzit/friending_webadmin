"use client";

import { useEffect, useState } from "react";
import { adminCall } from "./adminClient";
import { waitlistData, type Answer, type WaitlistAction, waitlistAction, waitlistBody } from "./waitlist";
import { storedSessionCommand, sessionCommandStorage, storeSessionCommand } from "./sessionCommandStorage";

export type Fields = Record<string, string>;
export type Mutation = "waitlist_area_save" | "waitlist_setting_save" | "waitlist_open" | "waitlist_announce" | "waitlist_message_send";
export type Confirm = (action: Mutation, fields: Fields, title: string, copy: string) => void;
export type Pending = { operator: string; action: Mutation; fields: Fields };
export const STORAGE_KEY = "friending.waitlist.pending.v1";
const MUTATIONS: readonly string[] = ["waitlist_area_save", "waitlist_setting_save", "waitlist_open", "waitlist_announce", "waitlist_message_send"];
export function readPending(operator: string) {
  return storedSessionCommand(sessionCommandStorage(), STORAGE_KEY, (v): Pending | null => {
    if (!v || typeof v !== "object") return null;
    const c = v as Partial<Pending>;
    return c.operator === operator && c.action && waitlistAction(c.action) && MUTATIONS.includes(c.action)
      && c.fields && typeof c.fields === "object" && waitlistBody(c.action, c.fields) ? c as Pending : null;
  });
}
export function savePending(command: Pending | null) {
  return storeSessionCommand(sessionCommandStorage(), STORAGE_KEY, command);
}
export function useWaitlistRead<A extends WaitlistAction>(action: A, fields: Fields | null, revision: number) {
  const serialized = fields && JSON.stringify(fields);
  const identity = JSON.stringify([action, serialized, revision]);
  const [record, setRecord] = useState<{ identity: string; data: Answer<A> | null; error: boolean } | null>(null);
  useEffect(() => {
    if (!serialized) return;
    const active = new AbortController();
    const { signal } = active;
    void adminCall(action, JSON.parse(serialized), signal).then(reply => {
      if (signal.aborted) return;
      const data = reply?.success === true ? waitlistData(action, reply.data) : null;
      setRecord({ identity, data, error: data === null });
    });
    return () => active.abort();
  }, [action, identity, serialized]);
  return record?.identity === identity ? record : { data: null, error: false };
}
