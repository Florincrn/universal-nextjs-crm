import { defineCms, defineCollection, defineForm, definePage, field } from "@crnweb/sdk/schema";

/**
 * Single Source of Truth for this client instance.
 * Clone the repository for a new client, edit this file, and the CRM
 * automatically generates page editors, collections CRUD, forms, and white-label branding.
 */
export const cmsConfig = defineCms({
  brand: {
    name: "Acme Studio",
    tagline: "Client Dashboard",
    domain: "example.com",
    accent: "#1350C6",
    logoText: "ACM",
  },
  pages: {
    home: definePage({
      label: "Home",
      path: "/",
      description: "Hero section, core value proposition, and primary call to action.",
      fields: {
        heroHeadline: field.text("Hero Headline", {
          required: true,
          default: "Fast websites built to turn visitors into clients",
          maxLength: 120,
        }),
        heroSubtext: field.textarea("Hero Subtext", {
          default:
            "Editorial design, Next.js performance, and full content control from your own dashboard.",
          maxLength: 280,
        }),
        heroPrimaryCta: field.text("Primary Button Label", {
          default: "Request a quote",
          maxLength: 40,
        }),
        heroPrimaryLink: field.link("Primary Button Link", {
          default: "/contact",
        }),
        heroImage: field.image("Hero Image"),
      },
    }),
    services: definePage({
      label: "Services",
      path: "/services",
      description: "Overview and core positioning for the services page.",
      fields: {
        title: field.text("Page Title", {
          required: true,
          default: "What we build for your business",
        }),
        intro: field.textarea("Short Description", {
          default: "Clear packages, zero hidden fees, engineered for measurable conversions.",
        }),
      },
    }),
    contact: definePage({
      label: "Contact",
      path: "/contact",
      description: "Public contact details and office location.",
      fields: {
        headline: field.text("Section Headline", {
          default: "Let's talk about your project",
        }),
        email: field.text("Public Email", {
          default: "hello@example.com",
        }),
        phone: field.text("Phone", {
          default: "+1 (555) 010-2040",
        }),
        address: field.text("Address", {
          default: "Austin, TX",
        }),
      },
    }),
  },
  collections: {
    services: defineCollection({
      label: "Services",
      singularLabel: "Service",
      description: "List of services and packages displayed on the website.",
      sortable: true,
      icon: "Briefcase",
      fields: {
        title: field.text("Service Name", { required: true }),
        priceLabel: field.text("Starting Price", {
          placeholder: "from $1,500",
        }),
        summary: field.textarea("Short Summary", { required: true }),
        featured: field.boolean("Featured on Home Page", { default: false }),
      },
    }),
    team: defineCollection({
      label: "Team",
      singularLabel: "Member",
      description: "Team members displayed on the About page.",
      sortable: true,
      icon: "UsersThree",
      fields: {
        name: field.text("Full Name", { required: true }),
        role: field.text("Role", { required: true }),
        bio: field.textarea("Short Bio"),
        avatar: field.image("Profile Photo"),
      },
    }),
    faq: defineCollection({
      label: "FAQ",
      singularLabel: "Question",
      description: "Frequently asked questions displayed above the contact form.",
      sortable: true,
      icon: "Question",
      fields: {
        question: field.text("Question", { required: true }),
        answer: field.textarea("Answer", { required: true }),
      },
    }),
  },
  forms: {
    contact: defineForm({
      label: "Contact Form",
      description: "General inquiries received from the contact page.",
      fields: ["name", "email", "phone", "message"],
      notifyOnSubmit: true,
    }),
    quote: defineForm({
      label: "Quote Request",
      description: "Qualified leads submitted through the main quote funnel.",
      fields: ["name", "email", "company", "budget", "details"],
      notifyOnSubmit: true,
    }),
  },
});

export type AppCmsConfig = typeof cmsConfig;
