import { revalidateTag } from "next/cache";
import { verifyRevalidateSignature } from "@crnweb/sdk/next";

export async function POST(req: Request) {
  const secret = process.env.REVALIDATE_WEBHOOK_SECRET ?? "";
  const rawBody = await req.text();
  const signature = req.headers.get("x-crn-signature");

  if (!verifyRevalidateSignature(rawBody, signature, secret)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }

  revalidateTag("cms-snapshot");
  return Response.json({ revalidated: true, at: Date.now() });
}
