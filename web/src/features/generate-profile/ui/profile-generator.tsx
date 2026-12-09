"use client";

import { useState, type ChangeEvent } from "react";
import { errorMessage, withBase } from "@/shared/api";
import { useGenerateProfile } from "@/shared/api/generated/endpoints/profiles/profiles";
import type { ProfileResult } from "@/shared/api/generated/model";
import { Button, ErrorText, SparkleIcon, Spinner } from "@/shared/ui";
import { uploadPhotos } from "../model/upload";

export const MAX_PROFILE_IMAGES = 10;
const ACCEPT = "image/png,image/jpeg,image/webp";

export interface ProfileProduct {
  product_name: string;
  colors: string;
  pods: { name: string; spec: string }[];
}

interface Props {
  product: ProfileProduct;
  initialPhotos: string[];
  onGenerated: (result: ProfileResult) => void;
  onCancel?: () => void;
  intro: string;
}

export function ProfileGenerator({ product, initialPhotos, onGenerated, onCancel, intro }: Props) {
  const [added, setAdded] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generate = useGenerateProfile({ mutation: { onSuccess: onGenerated } });

  const photos = [...new Set([...initialPhotos, ...added])].filter((name) => !removed.includes(name)).slice(0, MAX_PROFILE_IMAGES);
  const busy = generate.isPending;

  const add = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_PROFILE_IMAGES - photos.length);
    e.target.value = "";
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
    const result = await uploadPhotos(files);
    setAdded((prev) => [...prev, ...result.names]);
    setRemoved((prev) => prev.filter((name) => !result.names.includes(name)));
    if (result.error) setError(errorMessage(result.error));
    setUploading(false);
  };

  const run = () => {
    if (!product.product_name.trim()) {
      setError("제품명을 먼저 적어 주세요.");
      return;
    }
    setError(null);
    generate.mutate({ data: { ...product, images: photos } });
  };

  const shownError = error ?? generate.error?.message ?? null;

  return (
    <div className="space-y-3 rounded-lg border border-primary/40 bg-primary-soft/40 p-3">
      <p className="text-xs text-gray-600">{intro}</p>
      <div className="flex flex-wrap gap-2">
        {photos.map((name, i) => (
          <div key={name} className="relative h-20 w-20 overflow-hidden rounded-md border bg-white">
            <img src={withBase(`/api/uploads/${name}`)} alt={`사진 ${i + 1}`} className="h-full w-full object-contain" />
            <span className="absolute left-1 top-1 rounded bg-white/90 px-1 text-[10px] text-gray-600">{i + 1}</span>
            <button
              type="button"
              onClick={() => setRemoved((prev) => [...prev, name])}
              disabled={busy}
              aria-label={`사진 ${i + 1} 빼기`}
              className="absolute right-1 top-1 rounded bg-white/90 px-1 text-xs text-gray-600 hover:text-danger"
            >
              ✕
            </button>
          </div>
        ))}
        {photos.length < MAX_PROFILE_IMAGES && (
          <label
            className={`flex h-20 w-20 flex-col items-center justify-center rounded-md border border-dashed bg-white text-xs text-gray-500 ${
              uploading ? "opacity-40" : "cursor-pointer hover:border-primary hover:text-primary"
            }`}
          >
            {uploading ? <Spinner className="h-4 w-4" /> : <span className="text-xl leading-none">+</span>}
            <span className="text-gray-400">
              {photos.length}/{MAX_PROFILE_IMAGES}
            </span>
            <input type="file" accept={ACCEPT} multiple onChange={add} disabled={uploading} className="hidden" />
          </label>
        )}
      </div>
      {busy && (
        <div className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed bg-white py-6 text-sm text-gray-500">
          <Spinner className="h-4 w-4" /> 사진 {photos.length}장을 보고 제품 규칙을 만드는 중 (10~30초)
        </div>
      )}
      {shownError && (
        <div className="text-xs text-danger">
          <ErrorText message={shownError} />
        </div>
      )}
      <div className="flex gap-2">
        <Button variant="primary" onClick={run} disabled={busy || uploading || photos.length === 0}>
          {busy ? <Spinner /> : <SparkleIcon />}
          {busy ? "만드는 중…" : "AI로 제품 규칙 만들기"}
        </Button>
        {onCancel && (
          <Button onClick={onCancel} disabled={busy}>
            취소
          </Button>
        )}
      </div>
    </div>
  );
}
