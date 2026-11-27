import { notFound } from "next/navigation";
import { cmsConfig } from "@cms-config";
import { CollectionClient } from "./collection-client";

export const dynamic = "force-dynamic";

export default async function CollectionDynamicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const collections = cmsConfig.collections as Record<
    string,
    (typeof cmsConfig.collections)[keyof typeof cmsConfig.collections]
  >;
  const def = collections[slug];

  if (!def) {
    notFound();
  }

  return <CollectionClient slug={slug} def={def} />;
}
