import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { editorCall } from "@/lib/editorServer";
import { editorCookie, editorHost } from "@/lib/editorWire";
import NewsEditor from "@/components/editor/NewsEditor";

export const dynamic = "force-dynamic";
export const metadata = {title:{absolute:"Friending Newsroom"}};

export default async function EditorPage() {
  if ((await headers()).get("host")!==editorHost) notFound();
  const token=(await cookies()).get(editorCookie)?.value;
  const me=token ? await editorCall("me",{},{editor_session:token}) : null;
  return <NewsEditor email={me?.ok ? String(me.body.email) : ""} unavailable={!!me && !me.ok && me.status===503}/>;
}
