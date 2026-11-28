import { getCmsSnapshot, readCmsText, type SnapshotResponse } from "@crnweb/sdk/next";
import { QuoteForm } from "@/components/quote-form";

async function loadSnapshot(): Promise<SnapshotResponse | null> {
  const crmUrl = process.env.CRM_URL ?? process.env.NEXT_PUBLIC_CRM_URL;
  if (!crmUrl) return null;
  try {
    return await getCmsSnapshot({
      crmUrl,
      apiKey: process.env.CRM_API_KEY || undefined,
    });
  } catch {
    return null;
  }
}

export default async function HomePage() {
  const cms = await loadSnapshot();
  const headline = readCmsText(
    cms,
    "home.heroHeadline",
    "Fast websites built to turn visitors into clients",
  );
  const subtext = readCmsText(
    cms,
    "home.heroSubtext",
    "Editorial design, Next.js performance, and full content control from your own dashboard.",
  );
  const ctaLabel = readCmsText(cms, "home.heroPrimaryCta", "Request a quote");
  const services = cms?.collections?.services ?? [];

  return (
    <main style={{ maxWidth: 880, margin: "0 auto", padding: "64px 24px" }}>
      <header style={{ borderBottom: "1px solid #242A30", paddingBottom: 40, marginBottom: 48 }}>
        <div style={{ fontSize: 13, color: "#9BA3AE", marginBottom: 12 }}>
          {cms ? `${cms.brand.name} · Snapshot v${cms.version}` : "Fallback mode (CRM offline)"}
        </div>
        <h1 style={{ fontSize: 42, lineHeight: 1.15, margin: "0 0 16px" }}>{headline}</h1>
        <p style={{ fontSize: 18, color: "#A9B2BC", margin: "0 0 28px", maxWidth: 640 }}>
          {subtext}
        </p>
        <a
          href="#quote-form"
          data-track="cta_request_quote"
          style={{
            display: "inline-block",
            backgroundColor: "#1350C6",
            color: "#FFFFFF",
            padding: "12px 22px",
            textDecoration: "none",
            fontWeight: 600,
          }}
        >
          {ctaLabel}
        </a>
      </header>

      {services.length > 0 ? (
        <section style={{ marginBottom: 56 }}>
          <h2 style={{ fontSize: 22, marginBottom: 16 }}>Services (synced from CRM)</h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 16,
            }}
          >
            {services.map((item) => (
              <article
                key={item.id}
                style={{
                  border: "1px solid #242A30",
                  backgroundColor: "#13171B",
                  padding: 20,
                }}
              >
                <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>
                  {String(item.data.title ?? item.slug)}
                </h3>
                <p style={{ margin: 0, fontSize: 14, color: "#9BA3AE" }}>
                  {String(item.data.summary ?? "")}
                </p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section id="quote-form">
        <h2 style={{ fontSize: 22, marginBottom: 16 }}>Request a quote</h2>
        <QuoteForm />
      </section>
    </main>
  );
}
