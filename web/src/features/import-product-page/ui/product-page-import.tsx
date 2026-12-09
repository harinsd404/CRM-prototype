"use client";

import { useState } from "react";
import { useImportPageImages, useImportProductPage } from "@/shared/api/generated/endpoints/product-pages/product-pages";
import type { PageImportResult } from "@/shared/api/generated/model";
import { Button, CheckIcon, ErrorText, Spinner } from "@/shared/ui";
import { ZoomOverlay } from "./zoom-overlay";

interface Props {
  podNames: string[];
  onApply: (result: PageImportResult) => void;
  onPhotos: (names: string[]) => void;
  maxPhotos: number;
  photoTarget: string;
  defaultOpen: boolean;
}

const inputClass = "w-full rounded-lg border bg-white p-2.5 text-sm";

export function ProductPageImport({ podNames, onApply, onPhotos, maxPhotos, photoTarget, defaultOpen }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const [url, setUrl] = useState("");
  const [imported, setImported] = useState<string[]>([]);
  const [zoom, setZoom] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [photoNote, setPhotoNote] = useState<string | null>(null);

  const page = useImportProductPage();
  const photos = useImportPageImages({
    mutation: {
      onSuccess: (images) => {
        onPhotos(images.map((image) => image.name));
        setImported((prev) => [...prev, ...images.map((image) => image.source)]);
        setPhotoNote(`사진 ${images.length}장을 ${photoTarget}에 넣었습니다.`);
        setPicked([]);
      },
    },
  });
  const result = page.data ?? null;
  const busy = page.isPending ? "page" : photos.isPending ? "photos" : null;
  const error = page.error ?? photos.error;

  const load = () => {
    setApplied(false);
    setPicked([]);
    setImported([]);
    setPhotoNote(null);
    photos.reset();
    page.mutate({ data: { url: url.trim(), pods: podNames } });
  };

  const toggle = (src: string) => {
    if (imported.includes(src)) return;
    setPicked((prev) => (prev.includes(src) ? prev.filter((u) => u !== src) : prev.length < maxPhotos ? [...prev, src] : prev));
  };

  return (
    <section className="rounded-lg border border-primary/40 bg-primary-soft/40 p-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold text-ink"
      >
        <span>
          삼성닷컴 제품 페이지로 시작하기
          <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-white">추천</span>
          {!open && <span className="ml-2 text-xs font-normal text-gray-500">주소만 넣으면 제품명·컬러·스펙·사진 후보를 채웁니다</span>}
        </span>
        <span className="text-xs text-gray-500">{open ? "접기 ▲" : "펼치기 ▼"}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-gray-500">
            제품 페이지 주소를 넣으면 제품 정보·스펙·구매 페이지를 읽어 제품명, 컬러, Pod별 스펙을 정리합니다
            {podNames.length > 0 ? ` (지금 Pod ${podNames.length}개 기준)` : " (Pod가 없으면 페이지 내용으로 제안)"}. 스펙은 카피
            팩트체크의 근거가 되니 채우기 전에 확인해 주세요.
          </p>
          <div className="flex gap-2">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (url.trim() && !busy) load();
                }
              }}
              aria-label="삼성닷컴 제품 페이지 주소"
              placeholder="https://www.samsung.com/sec/smartphones/galaxy-z-fold8/"
              className={inputClass}
            />
            <Button variant="primary" onClick={load} disabled={!url.trim() || !!busy} className="shrink-0">
              {busy === "page" && <Spinner />}
              {busy === "page" ? "읽는 중… (20~40초)" : "가져오기"}
            </Button>
          </div>
          {error && (
            <div className="text-xs text-danger">
              <ErrorText message={error.message} />
            </div>
          )}

          {result && (
            <div className="space-y-3 rounded-lg border bg-white p-3 text-sm">
              <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[6rem_1fr]">
                <dt className="text-gray-500">제품명</dt>
                <dd>{result.product_name || "(못 찾음)"}</dd>
                <dt className="text-gray-500">컬러</dt>
                <dd>{result.colors || "(못 찾음)"}</dd>
              </dl>
              <ul className="space-y-1.5">
                {result.pods.map((pod) => (
                  <li key={pod.name} className="rounded bg-gray-50 p-2">
                    <span className="font-medium">{pod.name}</span>
                    <span className="ml-1 text-xs text-gray-400">{pod.key}</span>
                    <p className="mt-0.5 text-xs text-gray-700">{pod.spec}</p>
                  </li>
                ))}
              </ul>
              {result.warnings.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700">
                  {result.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <Button
                onClick={() => {
                  onApply(result);
                  setApplied(true);
                }}
                className="font-semibold"
              >
                {applied && <CheckIcon />}
                {applied ? "채웠습니다 (다시 채우기)" : "입력에 채우기"}
              </Button>

              {result.images.length > 0 && (
                <div className="space-y-2 border-t pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-gray-600">
                      제품 사진 후보 {result.images.length}장 — 글자·연출 없이 제품만 있는 컷(정면·측면·뒷면, 문이나 덮개를 연 모습)을
                      고르세요. 최대 {maxPhotos}장, {photoTarget}에 들어갑니다.
                    </p>
                    <Button
                      variant="primary"
                      onClick={() => photos.mutate({ data: { urls: picked } })}
                      disabled={picked.length === 0 || !!busy || maxPhotos === 0}
                      className="shrink-0"
                    >
                      {busy === "photos" && <Spinner />}
                      {maxPhotos === 0 ? "더 넣을 사진 칸이 없습니다" : `고른 사진 ${picked.length}장 가져오기`}
                    </Button>
                  </div>
                  {photoNote && <p className="text-xs text-primary-pressed">{photoNote}</p>}
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {result.images.map((image) => {
                      const on = picked.includes(image.url);
                      const done = imported.includes(image.url);
                      return (
                        <div key={image.url} className="group relative">
                          <button
                            type="button"
                            onClick={() => toggle(image.url)}
                            disabled={done}
                            aria-pressed={on}
                            title={`${image.width}×${image.height}`}
                            className={`relative block aspect-square w-full overflow-hidden rounded-md border-2 bg-white ${
                              on ? "border-primary" : done ? "border-gray-200 opacity-50" : "border-transparent hover:border-gray-300"
                            }`}
                          >
                            <img src={image.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" />
                            {on && (
                              <span className="absolute right-1 top-1 rounded-full bg-primary px-1.5 text-[10px] text-white">
                                {picked.indexOf(image.url) + 1}
                              </span>
                            )}
                            {done && (
                              <span className="absolute inset-x-0 bottom-0 bg-gray-900/70 py-0.5 text-center text-[11px] text-white">
                                가져옴
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setZoom(image.url)}
                            aria-label="크게 보기"
                            className="absolute left-1 top-1 rounded bg-white/90 px-1.5 text-xs text-gray-700 shadow hover:bg-white"
                          >
                            ⤢
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {zoom && <ZoomOverlay src={zoom} onClose={() => setZoom(null)} />}
    </section>
  );
}
