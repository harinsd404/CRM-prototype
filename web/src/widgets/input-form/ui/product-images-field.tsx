"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";
import { MAX_EXTRA_PRODUCT_IMAGES } from "@/entities/run";
import { uploadPhotos } from "@/features/generate-profile";
import { errorMessage, withBase } from "@/shared/api";
import { checkProductImages } from "@/shared/api/generated/endpoints/product-images/product-images";
import type { ImageInfo, ProductProfile } from "@/shared/api/generated/model";
import { ErrorText, Spinner, notifyUndo } from "@/shared/ui";
import { useDebounced } from "../lib/use-debounced";
import type { Baseline } from "../model/form";
import { slotUrl, usePhotoSlots, type Choices } from "../model/photos";

interface Props {
  value: Choices;
  onChange: (value: Choices) => void;
  extras: string[];
  onExtrasChange: (value: string[]) => void;
  baseline: Baseline | null;
  profile: ProductProfile | null;
  foldPhotos: boolean;
}

const ACCEPT = "image/png,image/jpeg,image/webp";
const EXTRA = "extra";

export function ProductImagesField({ value, onChange, extras, onExtrasChange, baseline, profile, foldPhotos }: Props) {
  const { slots, error: slotsError } = usePhotoSlots(profile, foldPhotos);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkInput = useDebounced({ product_images: value, extra_product_images: extras, profile }, 300);
  const check = useQuery({
    queryKey: ["/api/product-images/check", checkInput],
    queryFn: ({ signal }) => checkProductImages(checkInput, undefined, signal),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  }).data;

  const baseOf = (role: string) => (baseline ? (baseline.images[role] ?? null) : undefined);
  const sourceLabel = baseline ? baseline.label : "기본 사진";

  const set = (role: string, choice: string | null | undefined) => {
    const next = { ...value };
    if (choice === undefined) delete next[role];
    else next[role] = choice;
    onChange(next);
  };

  const upload = async (role: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(role);
    setError(null);
    const result = await uploadPhotos([file]);
    if (result.names[0]) set(role, result.names[0]);
    if (result.error) setError(errorMessage(result.error));
    setUploading(null);
  };

  const addExtras = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_EXTRA_PRODUCT_IMAGES - extras.length);
    e.target.value = "";
    if (files.length === 0) return;
    setUploading(EXTRA);
    setError(null);
    const result = await uploadPhotos(files);
    onExtrasChange([...extras, ...result.names]);
    if (result.error) setError(errorMessage(result.error));
    setUploading(null);
  };

  const shownError = error ?? slotsError?.message ?? null;

  return (
    <fieldset className="space-y-3">
      <legend className="flex w-full items-center justify-between gap-4 text-sm font-medium">
        <span>
          공식 제품 사진 — ③ 이미지를 만들 때 제품 모양·색의 기준으로 함께 보냄. 자리마다 사진을 바꾸거나 지울 수 있고, 다른
          각도·디테일 사진을 {MAX_EXTRA_PRODUCT_IMAGES}장까지 더 올릴 수 있음
        </span>
        <button
          type="button"
          onClick={() => {
            onChange(baseline ? { ...baseline.images } : {});
            onExtrasChange(baseline ? [...baseline.extras] : []);
          }}
          className="shrink-0 text-sm text-gray-500 underline hover:text-gray-900"
        >
          {sourceLabel}으로 되돌리기
        </button>
      </legend>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
        {slots.map((slot) => {
          const url = slotUrl(slot, value);
          const base = baseOf(slot.role);
          const changed = value[slot.role] !== base;
          const canRevert = changed && (base !== undefined ? base !== null : !!slot.default_url);
          const info = check?.images[slot.role];
          return (
            <div key={slot.role} className="flex flex-col rounded-lg border p-2">
              <div className="flex aspect-square items-center justify-center overflow-hidden rounded-md bg-gray-50">
                {uploading === slot.role ? (
                  <Spinner className="h-5 w-5 text-gray-400" />
                ) : url ? (
                  <img src={url} alt={slot.label} className="h-full w-full object-contain" />
                ) : (
                  <span className="text-xs text-gray-400">사진 없음</span>
                )}
              </div>
              <p className="mt-2 text-xs font-medium">
                {slot.label}
                {changed && <span className="ml-1 text-primary">{url ? "· 바꿈" : "· 지움"}</span>}
              </p>
              <ImageMeta info={info} />
              <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1 text-xs">
                <label className="cursor-pointer text-primary hover:underline">
                  {url ? "바꾸기" : "올리기"}
                  <input
                    type="file"
                    accept={ACCEPT}
                    onChange={(e) => upload(slot.role, e)}
                    disabled={uploading !== null}
                    className="hidden"
                  />
                </label>
                {url && (
                  <button
                    type="button"
                    onClick={() => {
                      set(slot.role, null);
                      notifyUndo(`'${slot.label}' 사진을 삭제했습니다.`, () => onChange(value));
                    }}
                    className="text-gray-500 hover:text-danger"
                  >
                    삭제
                  </button>
                )}
                {canRevert && (
                  <button type="button" onClick={() => set(slot.role, base)} className="text-gray-500 hover:text-gray-900">
                    {sourceLabel}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {extras.map((name, i) => (
          <div key={name} className="flex flex-col rounded-lg border p-2">
            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-md bg-gray-50">
              <img src={withBase(`/api/uploads/${name}`)} alt={`추가 사진 ${i + 1}`} className="h-full w-full object-contain" />
            </div>
            <p className="mt-2 text-xs font-medium">추가 사진 {i + 1}</p>
            <ImageMeta info={check?.images[name]} />
            <div className="mt-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  onExtrasChange(extras.filter((_, j) => j !== i));
                  notifyUndo(`추가 사진 ${i + 1}을 삭제했습니다.`, () => onExtrasChange(extras));
                }}
                className="text-gray-500 hover:text-danger"
              >
                삭제
              </button>
            </div>
          </div>
        ))}

        {extras.length < MAX_EXTRA_PRODUCT_IMAGES && (
          <label
            className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-gray-500 ${
              uploading ? "opacity-40" : "cursor-pointer hover:border-primary hover:text-primary"
            }`}
          >
            {uploading === EXTRA ? <Spinner className="h-5 w-5" /> : <span className="text-2xl leading-none">+</span>}
            <span>사진 추가</span>
            <span className="text-gray-400">
              {extras.length}/{MAX_EXTRA_PRODUCT_IMAGES}
            </span>
            <input type="file" accept={ACCEPT} multiple onChange={addExtras} disabled={uploading !== null} className="hidden" />
          </label>
        )}
      </div>

      {check && check.warnings.length > 0 && (
        <ul className="space-y-0.5 rounded-lg bg-warning-soft p-3 text-xs text-warning">
          {check.warnings.map((warning) => (
            <li key={warning}>⚠ {warning}</li>
          ))}
        </ul>
      )}
      {shownError && (
        <div className="text-xs text-danger">
          <ErrorText message={shownError} />
        </div>
      )}
    </fieldset>
  );
}

function ImageMeta({ info }: { info?: ImageInfo }) {
  if (!info) return null;
  const warning = info.warning;
  return (
    <p className={`mt-0.5 text-[11px] ${warning ? "font-medium text-warning" : "text-gray-400"}`} title={warning ?? undefined}>
      {info.width}×{info.height}
      {warning && " · 화질 낮음"}
    </p>
  );
}
