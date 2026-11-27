import test from "node:test";
import assert from "node:assert/strict";
import {
  defineCms,
  definePage,
  defineCollection,
  defineForm,
  field,
  extractPageFieldEntries,
} from "./schema.js";

test("defineCms and extractPageFieldEntries produce canonical page keys", () => {
  const config = defineCms({
    brand: {
      name: "Test Client",
      domain: "example.com",
      accent: "#4F46E5",
    },
    pages: {
      home: definePage({
        label: "Home",
        path: "/",
        fields: {
          title: field.text("Title", { default: "Hello" }),
          active: field.boolean("Active", { default: true }),
        },
      }),
    },
    collections: {
      services: defineCollection({
        label: "Services",
        singularLabel: "Service",
        sortable: true,
        fields: {
          name: field.text("Name", { required: true }),
        },
      }),
    },
    forms: {
      contact: defineForm({
        label: "Contact",
        fields: ["name", "email"],
      }),
    },
  });

  const entries = extractPageFieldEntries(config);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].key, "home.title");
  assert.equal(entries[0].defaultValue, "Hello");
  assert.equal(entries[1].key, "home.active");
  assert.equal(entries[1].defaultValue, "true");
});
