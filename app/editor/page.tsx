import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { editorCall } from "@/lib/editorServer";
import { deskCookie, editorDesk } from "@/lib/editorWire";
import NewsEditor from "@/components/editor/NewsEditor";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const city = editorDesk((await headers()).get("host"))==="budapest";
  return {title:{absolute:city ? "budapest.app Newsroom" : "Friending Newsroom"}};
}

export default async function EditorPage() {
  const desk=editorDesk((await headers()).get("host"));
  if (!desk) notFound();
  const token=(await cookies()).get(deskCookie(desk))?.value;
  const me=token ? await editorCall("me",{},{editor_session:token},undefined,desk) : null;
  return <NewsEditor desk={desk} email={me?.ok ? String(me.body.email) : ""} unavailable={!!me && !me.ok && me.status===503}/>;
}
