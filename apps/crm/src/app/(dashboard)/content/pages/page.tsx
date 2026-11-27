import { getInitialPagesData } from "@/lib/dashboard-data";
import { PagesEditorClient } from "./pages-editor-client";

export const dynamic = "force-dynamic";

export default function PagesContentPage() {
  const initialPages = getInitialPagesData();
  return <PagesEditorClient initialPages={initialPages} />;
}
