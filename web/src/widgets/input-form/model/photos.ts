"use client";

import { withBase } from "@/shared/api";
import { useListProductImages } from "@/shared/api/generated/endpoints/product-images/product-images";
import type { ProductImage, ProductProfile } from "@/shared/api/generated/model";

export interface VisiblePhoto {
  label: string;
  url: string;
}

export type Choices = Record<string, string | null>;

export function usePhotoSlots(profile: ProductProfile | null, foldPhotos: boolean) {
  const fold = useListProductImages();
  const foldSlots = fold.data ?? [];
  const defaults: Record<string, string | null> = foldPhotos
    ? Object.fromEntries(foldSlots.map((slot) => [slot.role, slot.default_url]))
    : {};
  const slots: ProductImage[] = profile
    ? profile.photo_slots.map((slot) => ({ role: slot.key, label: slot.label, default_url: defaults[slot.key] ?? null }))
    : foldSlots;
  return { slots, error: fold.error };
}

export function slotUrl(slot: ProductImage, value: Choices) {
  const choice = value[slot.role];
  if (choice === undefined) return withBase(slot.default_url);
  return choice === null ? null : withBase(`/api/uploads/${choice}`);
}

export function visiblePhotos(slots: ProductImage[], value: Choices, extras: string[]): VisiblePhoto[] {
  return [
    ...slots.flatMap((slot) => {
      const url = slotUrl(slot, value);
      return url ? [{ label: slot.label, url }] : [];
    }),
    ...extras.map((name, i) => ({ label: `추가 사진 ${i + 1}`, url: withBase(`/api/uploads/${name}`) })),
  ];
}
