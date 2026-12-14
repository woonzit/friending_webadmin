import "server-only";
import { getMessages } from "next-intl/server";
import { clientMessagePaths, friendingEditorMessages, pickClientMessages, type ClientMessageScopeName } from "@/lib/clientMessageScopes";

/**
 * The messages a layout's `NextIntlClientProvider` ships for `scope`, in the request's
 * locale. Server components keep the full catalogue (`getTranslations`).
 */
export async function clientMessages(scope: ClientMessageScopeName) {
  const messages = pickClientMessages(await getMessages(), clientMessagePaths(scope));
  if (scope === "editor") {
    return friendingEditorMessages(messages);
  }
  return messages;
}
