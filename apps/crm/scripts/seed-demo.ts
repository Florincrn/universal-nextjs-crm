import { createDbContext } from "../src/db";
import { hashPassword, randomId } from "../src/lib/security/crypto";
import { ROLE_PRESETS } from "../src/lib/security/rbac";
import { writeSecurityLog } from "../src/lib/security/audit";
import { publishAllDrafts } from "../src/lib/cms/publish";

async function main() {
  const { sqlite } = createDbContext();
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  // 1. Ensure Demo Admin User exists (synthetic local demo account)
  let admin = sqlite
    .prepare(`SELECT id, email FROM users WHERE email = 'admin@example.com' LIMIT 1`)
    .get() as { id: string; email: string } | undefined;

  if (!admin) {
    const adminId = randomId("usr");
    sqlite
      .prepare(
        `INSERT INTO users (
          id, email, name, password_hash, role_preset, permissions_json,
          totp_enabled, is_active, created_at, updated_at
        ) VALUES (?, 'admin@example.com', 'Demo Admin', ?, 'admin', ?, 1, 1, ?, ?)`,
      )
      .run(
        adminId,
        hashPassword("DemoAdmin2026!"),
        JSON.stringify(ROLE_PRESETS.admin),
        now,
        now,
      );
    admin = { id: adminId, email: "admin@example.com" };
  }

  // Clear previous demo analytics/leads/funnels/collections so script is idempotent
  sqlite.prepare(`DELETE FROM analytics_events`).run();
  sqlite.prepare(`DELETE FROM funnels`).run();
  sqlite.prepare(`DELETE FROM leads`).run();
  sqlite.prepare(`DELETE FROM collection_items`).run();
  sqlite.prepare(`DELETE FROM publish_snapshots`).run();

  // 2. Seed collections & publish v1, then create 2 pending drafts
  const insCol = sqlite.prepare(`
    INSERT INTO collection_items (
      id, collection_slug, slug, sort_order, status,
      draft_data_json, published_data_json, updated_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'draft', ?, NULL, ?, ?, ?)
  `);

  const servicesData = [
    {
      slug: "nextjs-website",
      data: {
        title: "Next.js Marketing Website",
        priceLabel: "from $2,400",
        summary: "Fast App Router architecture, technical SEO, and a private client CMS.",
        featured: true,
      },
    },
    {
      slug: "custom-ecommerce",
      data: {
        title: "Custom E-Commerce Storefront",
        priceLabel: "from $4,800",
        summary: "Streamlined checkout, Stripe integration, and full conversion funnel tracking.",
        featured: true,
      },
    },
    {
      slug: "performance-audit",
      data: {
        title: "SEO & Core Web Vitals Audit",
        priceLabel: "$850",
        summary: "Full LCP/CLS/INP optimization plus cookieless & GA4 Consent Mode v2 tracking.",
        featured: false,
      },
    },
  ];

  servicesData.forEach((s, idx) => {
    insCol.run(
      randomId("itm"),
      "services",
      s.slug,
      idx,
      JSON.stringify(s.data),
      admin.id,
      now - 5 * dayMs,
      now - 5 * dayMs,
    );
  });

  insCol.run(
    randomId("itm"),
    "team",
    "alex-morgan",
    0,
    JSON.stringify({
      name: "Alex Morgan",
      role: "Lead Next.js Engineer",
      bio: "Builds fast web applications and isolated client architectures for B2B teams.",
      avatar: "",
    }),
    admin.id,
    now - 4 * dayMs,
    now - 4 * dayMs,
  );

  insCol.run(
    randomId("itm"),
    "faq",
    "how-long-does-delivery-take",
    0,
    JSON.stringify({
      question: "How long does it take to launch a website with a built-in CRM?",
      answer: "Usually 2 to 4 weeks depending on the number of pages and custom integrations.",
    }),
    admin.id,
    now - 4 * dayMs,
    now - 4 * dayMs,
  );

  // Publish v1 snapshot
  await publishAllDrafts({ id: admin.id, email: admin.email, ipAddress: "127.0.0.1" }, sqlite);

  // Make 2 unpublished draft edits so Publish badge & diff viewer show real changes
  sqlite
    .prepare(
      `UPDATE content_fields SET draft_value = ?, updated_by = ?, updated_at = ? WHERE key = 'home.heroHeadline'`,
    )
    .run("Next.js websites with built-in CRM and conversion funnels", admin.id, now - 3600_000);
  sqlite
    .prepare(
      `UPDATE content_fields SET draft_value = ?, updated_by = ?, updated_at = ? WHERE key = 'home.heroPrimaryCta'`,
    )
    .run("Book a free walkthrough", admin.id, now - 1800_000);

  // 3. Seed 14 days of synthetic cookieless traffic & multi-step funnel journeys
  const insEv = sqlite.prepare(`
    INSERT INTO analytics_events (
      session_id, event_type, path, target, meta_json,
      referrer, utm_source, utm_medium, utm_campaign,
      device_type, browser, os, created_at
    ) VALUES (?, ?, ?, ?, '{}', ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const sources = [
    { src: "google", med: "cpc", camp: "web-design-q4", ref: "https://google.com" },
    { src: "google", med: "organic", camp: "", ref: "https://google.com" },
    { src: "meta", med: "paid_social", camp: "lead-gen-q4", ref: "https://instagram.com" },
    { src: "linkedin", med: "social", camp: "b2b-outreach", ref: "https://linkedin.com" },
    { src: "", med: "", camp: "", ref: "" },
  ];

  const leadSessions: Array<{
    sessionId: string;
    ts: number;
    formSlug: string;
    sourcePath: string;
    utmSource: string;
    utmMedium: string;
    utmCampaign: string;
  }> = [];

  const seedTx = sqlite.transaction(() => {
    let sessCounter = 0;
    for (let d = 13; d >= 0; d--) {
      const dayBase = now - d * dayMs;
      const sessionsToday = 16 + ((14 - d) % 7) * 3;

      for (let s = 0; s < sessionsToday; s++) {
        sessCounter++;
        const sid = `demo_sess_${d}_${s}`;
        const src = sources[sessCounter % sources.length];
        const device =
          sessCounter % 3 === 0 ? "mobile" : sessCounter % 11 === 0 ? "tablet" : "desktop";
        const browser = device === "mobile" ? "Safari" : sessCounter % 2 === 0 ? "Chrome" : "Edge";
        const os = device === "mobile" ? "iOS" : "Windows";
        const t0 = dayBase - ((s * 27) % 720) * 60_000;

        insEv.run(sid, "pageview", "/", "", src.ref, src.src, src.med, src.camp, device, browser, os, t0);

        if (sessCounter % 10 < 7) {
          insEv.run(
            sid,
            "pageview",
            "/services",
            "",
            src.ref,
            src.src,
            src.med,
            src.camp,
            device,
            browser,
            os,
            t0 + 25_000,
          );

          if (sessCounter % 10 < 3) {
            insEv.run(
              sid,
              "click",
              "/services",
              "cta_request_quote",
              src.ref,
              src.src,
              src.med,
              src.camp,
              device,
              browser,
              os,
              t0 + 55_000,
            );
            insEv.run(
              sid,
              "form_start",
              "/contact",
              "quote",
              src.ref,
              src.src,
              src.med,
              src.camp,
              device,
              browser,
              os,
              t0 + 70_000,
            );

            if (sessCounter % 20 === 1 || sessCounter % 20 === 2) {
              insEv.run(
                sid,
                "form_submit",
                "/contact",
                "quote",
                src.ref,
                src.src,
                src.med,
                src.camp,
                device,
                browser,
                os,
                t0 + 135_000,
              );
              leadSessions.push({
                sessionId: sid,
                ts: t0 + 135_000,
                formSlug: "quote",
                sourcePath: "/contact",
                utmSource: src.src,
                utmMedium: src.med,
                utmCampaign: src.camp,
              });
            }
          }
        } else if (sessCounter % 10 === 8) {
          insEv.run(
            sid,
            "click",
            "/",
            "cta_book_call",
            src.ref,
            src.src,
            src.med,
            src.camp,
            device,
            browser,
            os,
            t0 + 18_000,
          );
        } else if (sessCounter % 10 === 9) {
          insEv.run(
            sid,
            "click",
            "/",
            "cta_contact",
            src.ref,
            src.src,
            src.med,
            src.camp,
            device,
            browser,
            os,
            t0 + 20_000,
          );
          insEv.run(
            sid,
            "form_start",
            "/contact",
            "contact",
            src.ref,
            src.src,
            src.med,
            src.camp,
            device,
            browser,
            os,
            t0 + 40_000,
          );
          if (sessCounter % 30 === 9) {
            insEv.run(
              sid,
              "form_submit",
              "/contact",
              "contact",
              src.ref,
              src.src,
              src.med,
              src.camp,
              device,
              browser,
              os,
              t0 + 95_000,
            );
            leadSessions.push({
              sessionId: sid,
              ts: t0 + 95_000,
              formSlug: "contact",
              sourcePath: "/contact",
              utmSource: src.src,
              utmMedium: src.med,
              utmCampaign: src.camp,
            });
          }
        }
      }
    }
  });
  seedTx();

  // 4. Seed 2 ready-to-view Funnels
  const insFunnel = sqlite.prepare(`
    INSERT INTO funnels (id, name, description, steps_json, window_hours, is_primary, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, 24, ?, ?, ?, ?)
  `);

  insFunnel.run(
    randomId("fnl"),
    "Quote Request Funnel (Primary)",
    "From first website visit to submitting a qualified quote request.",
    JSON.stringify([
      { id: "1", label: "Visited Home", eventType: "pageview", path: "/" },
      { id: "2", label: "Viewed Services", eventType: "pageview", path: "/services" },
      { id: "3", label: "Clicked Request Quote", eventType: "click", target: "cta_request_quote" },
      { id: "4", label: "Submitted Quote Form", eventType: "form_submit", target: "quote" },
    ]),
    1,
    admin.id,
    now,
    now,
  );

  insFunnel.run(
    randomId("fnl"),
    "Quick Contact Funnel",
    "Direct conversion from the homepage contact button to form submission.",
    JSON.stringify([
      { id: "1", label: "Visited Home", eventType: "pageview", path: "/" },
      { id: "2", label: "Clicked Contact", eventType: "click", target: "cta_contact" },
      { id: "3", label: "Sent Message", eventType: "form_submit", target: "contact" },
    ]),
    0,
    admin.id,
    now,
    now,
  );

  // 5. Seed synthetic demo Leads linked to analytics sessions
  const demoPeople = [
    {
      name: "Claire Bennett",
      email: "claire@northstar-clinic.example",
      company: "Northstar Clinic",
      budget: "$4,000 - $6,000",
      details: "Looking for a fast Next.js redesign with appointment requests and ad attribution.",
      status: "new",
      notes: "Follow up tomorrow at 10:00 AM.",
    },
    {
      name: "David Mercer",
      email: "david@oakcraft.example",
      company: "Oakcraft Studio",
      budget: "$2,500 - $4,000",
      details: "Product catalog our team can edit without calling a developer.",
      status: "qualified",
      notes: "Sent initial scope estimate v1.",
    },
    {
      name: "Hannah Brooks",
      email: "hannah@brightdental.example",
      company: "Bright Dental Group",
      budget: "$5,000+",
      details: "New site + private CRM + GA4 integration for paid search campaigns.",
      status: "won",
      notes: "Signed agreement, kickoff scheduled Monday.",
    },
    {
      name: "Marcus Reid",
      email: "marcus@apexbuild.example",
      company: "Apex Build LLC",
      budget: "$2,000",
      details: "Clean company site and project quote intake form.",
      status: "contacted",
      notes: "Waiting on project photography.",
    },
    {
      name: "Sofia Lin",
      email: "sofia@atelierbloom.example",
      company: "Atelier Bloom",
      budget: "$3,000",
      details: "Landing page for corporate events and direct booking inquiries.",
      status: "new",
      notes: "",
    },
  ];

  const insLead = sqlite.prepare(`
    INSERT INTO leads (
      id, form_slug, status, data_json, session_id,
      source_path, utm_source, utm_medium, utm_campaign,
      notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  demoPeople.forEach((person, idx) => {
    const sess = leadSessions[leadSessions.length - 1 - idx] ?? leadSessions[0];
    insLead.run(
      randomId("lead"),
      sess?.formSlug ?? "quote",
      person.status,
      JSON.stringify({
        name: person.name,
        email: person.email,
        company: person.company,
        budget: person.budget,
        details: person.details,
      }),
      sess?.sessionId ?? null,
      sess?.sourcePath ?? "/contact",
      sess?.utmSource ?? "google",
      sess?.utmMedium ?? "cpc",
      sess?.utmCampaign ?? "web-design-q4",
      person.notes,
      sess?.ts ?? now - idx * dayMs,
      now,
    );
  });

  // 6. Add sample Security Logs entries
  writeSecurityLog(
    {
      severity: "info",
      category: "auth",
      action: "auth.login.success",
      actorId: admin.id,
      actorEmail: admin.email,
      ipAddress: "127.0.0.1",
      metadata: { method: "totp", mode: "demo-seed" },
    },
    sqlite,
  );
  writeSecurityLog(
    {
      severity: "warning",
      category: "security",
      action: "security.rate_limit.hit",
      ipAddress: "198.51.100.42",
      metadata: { route: "/api/auth/login", limit: 12 },
    },
    sqlite,
  );

  console.log("Demo data seeded successfully!");
  console.log("Demo admin: admin@example.com / DemoAdmin2026!");
  sqlite.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
