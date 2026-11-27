export type FieldType =
  "text" | "textarea" | "richtext" | "image" | "link" | "boolean" | "number" | "select";

export interface FieldOption {
  label: string;
  value: string;
}

export interface BaseFieldDef<T extends FieldType = FieldType> {
  type: T;
  label: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
  default?: string | number | boolean;
  options?: FieldOption[];
  maxLength?: number;
}

export type FieldMap = Record<string, BaseFieldDef>;

export interface PageDef<F extends FieldMap = FieldMap> {
  label: string;
  path?: string;
  description?: string;
  fields: F;
}

export interface CollectionDef<F extends FieldMap = FieldMap> {
  label: string;
  singularLabel: string;
  description?: string;
  sortable?: boolean;
  icon?: string;
  fields: F;
}

export interface FormDef {
  label: string;
  description?: string;
  fields: readonly string[];
  notifyOnSubmit?: boolean;
}

export interface BrandConfig {
  name: string;
  tagline?: string;
  domain: string;
  accent: string;
  logoText?: string;
  logoUrl?: string;
}

export interface CmsConfig<
  P extends Record<string, PageDef> = Record<string, PageDef>,
  C extends Record<string, CollectionDef> = Record<string, CollectionDef>,
  FM extends Record<string, FormDef> = Record<string, FormDef>,
> {
  brand: BrandConfig;
  pages: P;
  collections: C;
  forms: FM;
}

export const field = {
  text(
    label: string,
    opts: Omit<BaseFieldDef<"text">, "type" | "label"> = {},
  ): BaseFieldDef<"text"> {
    return { type: "text", label, ...opts };
  },
  textarea(
    label: string,
    opts: Omit<BaseFieldDef<"textarea">, "type" | "label"> = {},
  ): BaseFieldDef<"textarea"> {
    return { type: "textarea", label, ...opts };
  },
  richtext(
    label: string,
    opts: Omit<BaseFieldDef<"richtext">, "type" | "label"> = {},
  ): BaseFieldDef<"richtext"> {
    return { type: "richtext", label, ...opts };
  },
  image(
    label: string,
    opts: Omit<BaseFieldDef<"image">, "type" | "label"> = {},
  ): BaseFieldDef<"image"> {
    return { type: "image", label, ...opts };
  },
  link(
    label: string,
    opts: Omit<BaseFieldDef<"link">, "type" | "label"> = {},
  ): BaseFieldDef<"link"> {
    return { type: "link", label, ...opts };
  },
  boolean(
    label: string,
    opts: Omit<BaseFieldDef<"boolean">, "type" | "label"> = {},
  ): BaseFieldDef<"boolean"> {
    return { type: "boolean", label, ...opts };
  },
  number(
    label: string,
    opts: Omit<BaseFieldDef<"number">, "type" | "label"> = {},
  ): BaseFieldDef<"number"> {
    return { type: "number", label, ...opts };
  },
  select(
    label: string,
    options: FieldOption[],
    opts: Omit<BaseFieldDef<"select">, "type" | "label" | "options"> = {},
  ): BaseFieldDef<"select"> {
    return { type: "select", label, options, ...opts };
  },
} as const;

export function definePage<F extends FieldMap>(def: PageDef<F>): PageDef<F> {
  return def;
}

export function defineCollection<F extends FieldMap>(def: CollectionDef<F>): CollectionDef<F> {
  return def;
}

export function defineForm(def: FormDef): FormDef {
  return def;
}

export function defineCms<
  P extends Record<string, PageDef>,
  C extends Record<string, CollectionDef>,
  FM extends Record<string, FormDef>,
>(config: CmsConfig<P, C, FM>): CmsConfig<P, C, FM> {
  return config;
}

/**
 * Flattens all page field keys into canonical `pageSlug.fieldKey` entries
 * with their default values for seeding and validation.
 */
export function extractPageFieldEntries(config: CmsConfig): Array<{
  key: string;
  pageSlug: string;
  pageLabel: string;
  fieldKey: string;
  def: BaseFieldDef;
  defaultValue: string;
}> {
  const entries: Array<{
    key: string;
    pageSlug: string;
    pageLabel: string;
    fieldKey: string;
    def: BaseFieldDef;
    defaultValue: string;
  }> = [];

  for (const [pageSlug, page] of Object.entries(config.pages)) {
    for (const [fieldKey, def] of Object.entries(page.fields)) {
      entries.push({
        key: `${pageSlug}.${fieldKey}`,
        pageSlug,
        pageLabel: page.label,
        fieldKey,
        def,
        defaultValue: def.default !== undefined ? String(def.default) : "",
      });
    }
  }

  return entries;
}
