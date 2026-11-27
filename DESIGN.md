# DESIGN.md — Universal Next.js Client CRM

## Color System (Dark Mode Only — Locked)
- **Canvas:** `#0D1012` (Obsidian)
- **Sidebar / Chrome:** `#101418`
- **Primary Surface:** `#13181D`
- **Subtle / Hover Surface:** `#1A2129`
- **Hairline Border:** `#222A33` · Strong Border: `#33404F`
- **Foreground Primary:** `#F4F5F6` (Off-White)
- **Foreground Secondary:** `#B0BAC6` (high-legibility laptop contrast)
- **Foreground Muted:** `#7D8998`
- **Brand Primary Accent:** `#1350C6` (Cobalt Blue) · Hover `#1A5FE0` · Soft Surface `rgba(19, 80, 198, 0.16)` · Actionable Blue Text `#6BA0FF`
- **Semantic:** Success `#34D399`, Warning `#FBBF24`, Danger `#F87171`

## Geometry Lock (All-Sharp — 0px)
- **Zero rounded corners (`rounded-none`)** across cards, buttons, inputs, nav links, badges, tooltips, logo containers, and icon triggers.
- Clean square architectural grid aligned with `#222A33` 1px hairlines.

## Elevation (Neutral Layered Shadows, Zero Colored Glow)
- Compact neutral shadow layers for controls, panels, and floating drawers/tooltips.

## Typography (Weight Contrast + Laptop Legibility)
- **Headings & KPIs:** `Outfit` (`400`, `500`, `600`, `700`), `-0.03em` tracking, `tabular-nums`
- **UI & Body:** `Lexend Deca` (`300`, `400`, `500`, `600`), base `15px`, secondary `14px`, micro `13px`
- Deliberate weight tension: `font-light` (`300`) descriptions & metadata vs `font-medium` (`500`) actions vs `font-bold` (`700`) headlines & KPI figures.

## Copywriting
- Fact-led headlines that deliver the news immediately.
- Specific verb + concrete outcome CTAs (`Publish 2 changes`, `Edit website copy`).
- Plain English, zero dev jargon, zero exclamation marks.

## Iconography
- 100% `@phosphor-icons/react` (zero hand-drawn UI icon SVGs). `weight="regular"` resting, `weight="fill"` active.
