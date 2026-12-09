import type { ProductProfile, RunInput, TemplateOut } from "@/shared/api/generated/model";

export interface PodRow {
  name: string;
  key: string;
  spec: string;
  visual: string;
  enabled: boolean;
}

export type Fields = Omit<RunInput, "pods" | "target_id" | "template_id" | "product_images" | "extra_product_images" | "profile" | "profile_version"> & {
  target_id: string;
  template_id: number | null;
  product_images: Record<string, string | null>;
  extra_product_images: string[];
  profile: ProductProfile | null;
  profile_version: number | null;
};

export const EMPTY: Fields = {
  template_id: null,
  target_id: "P1",
  persona: "",
  mood: "HOT",
  product_name: "",
  colors: "",
  product_images: {},
  extra_product_images: [],
  profile: null,
  profile_version: null,
};

export function fieldsFrom(input: RunInput | null): Fields {
  if (!input) return EMPTY;
  const { pods: _pods, ...rest } = input;
  return {
    ...EMPTY,
    ...rest,
    target_id: rest.target_id ?? EMPTY.target_id,
    template_id: rest.template_id ?? null,
    product_images: rest.product_images ?? {},
    extra_product_images: rest.extra_product_images ?? [],
    profile: rest.profile ?? null,
    profile_version: rest.profile_version ?? null,
  };
}

export const rowsFrom = (input: RunInput | null): PodRow[] =>
  input?.pods.map((pod) => ({ name: pod.name, key: pod.key ?? "", spec: pod.spec ?? "", visual: pod.visual ?? "", enabled: true })) ?? [];

export const templateRows = (template: TemplateOut): PodRow[] =>
  template.pods.map((pod) => ({
    name: pod.name,
    key: pod.key ?? "",
    spec: pod.spec ?? "",
    visual: pod.visual ?? "",
    enabled: pod.enabled ?? true,
  }));

export function podsValid(rows: PodRow[]) {
  const names = rows.filter((row) => row.enabled).map((row) => row.name.trim());
  return names.length > 0 && names.every(Boolean) && new Set(names).size === names.length;
}

export type Baseline = { images: Record<string, string | null>; extras: string[]; label: string };

export const slotImages = (profile: ProductProfile, images: Record<string, string>) =>
  Object.fromEntries(profile.photo_slots.map((slot) => [slot.key, images[slot.key] ?? null]));

export const templateBaseline = (template: TemplateOut, fallback: ProductProfile): Baseline => ({
  images: slotImages(template.profile ?? fallback, template.product_images),
  extras: [...template.extra_product_images],
  label: "템플릿 사진",
});
