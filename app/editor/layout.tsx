import { NextIntlClientProvider } from "next-intl";
import { clientMessages } from "@/lib/clientMessages";

export default async function EditorLayout({children}:{children:React.ReactNode}) {
  return <NextIntlClientProvider messages={await clientMessages("editor")}>{children}</NextIntlClientProvider>;
}
