"use client";

import { useState } from "react";
import { ProfileEditor } from "@/entities/profile";
import { ProfileGenerator, type ProfileProduct } from "@/features/generate-profile";
import type { ProductProfile, ProfileResult } from "@/shared/api/generated/model";
import { Button, Spinner } from "@/shared/ui";

interface Props {
  profile: ProductProfile | null;
  source: string;
  product: ProfileProduct;
  currentPhotos: string[];
  onGenerated: (result: ProfileResult) => void;
  onEdit?: (profile: ProductProfile) => void;
  warnings: string[];
  newProduct: boolean;
}

export function ProfileField({ profile, source, product, currentPhotos, onGenerated, onEdit, warnings, newProduct }: Props) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [editing, setEditing] = useState(false);

  return (
    <fieldset className="space-y-3">
      <legend className="flex w-full items-center justify-between gap-4 text-sm font-medium">
        <span>제품 규칙 — ③ 이미지 프롬프트의 제품별 부분 (기기 묘사·제품 상태·사진 자리)</span>
        {!open && !newProduct && (
          <button type="button" onClick={() => setOpen(true)} className="shrink-0 text-sm text-primary hover:underline">
            사진으로 AI가 새로 만들기
          </button>
        )}
      </legend>

      <div className="rounded-lg border p-3 text-sm">
        {newProduct ? (
          <p className="text-xs text-gray-500">
            아직 없습니다. 아래 &apos;제품 사진&apos;에 사진을 올리고 AI로 만들어 주세요. Galaxy Z Fold라면 위에서 템플릿을 고르면 됩니다.
          </p>
        ) : profile ? (
          <>
            <p>
              <span className="font-medium">{profile.device_noun}</span>
              <span className="ml-2 text-xs text-gray-500">{source}</span>
            </p>
            <p className="mt-1 text-xs text-gray-600">
              제품 상태 {profile.states.map((s) => s.label).join(" · ")} / 사진 자리 {profile.photo_slots.map((s) => s.label).join(" · ")}
            </p>
            <button
              type="button"
              onClick={() => {
                setDetails(!details);
                setEditing(false);
              }}
              className="mt-1 text-xs text-gray-500 hover:text-gray-900"
            >
              {details ? "자세히 접기" : "자세히 보기"}
            </button>
            {details && editing && onEdit && (
              <div className="mt-2">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs text-gray-500">
                    여기서 고친 규칙은 이번 실행에만 쓰입니다. 템플릿에 남기려면 실행 화면에서 템플릿으로 저장하거나, 상단 &apos;템플릿&apos;에서
                    고치세요.
                  </p>
                  <Button size="sm" onClick={() => setEditing(false)} className="shrink-0">
                    고치기 닫기
                  </Button>
                </div>
                <ProfileEditor value={profile} onChange={onEdit} />
              </div>
            )}
            {details && !editing && (
              <div className="mt-2 space-y-2 text-xs text-gray-600">
                <pre className="whitespace-pre-wrap rounded bg-gray-50 p-2">
                  # Device{"\n"}
                  {profile.device_rules}
                </pre>
                {profile.states.map((state) => (
                  <pre key={state.key} className="whitespace-pre-wrap rounded bg-gray-50 p-2">
                    {state.label} — {state.brief_hint}
                    {"\n"}
                    {state.rules}
                  </pre>
                ))}
                {profile.copy_terms && <p>카피 공식 표기: {profile.copy_terms}</p>}
                {onEdit && (
                  <Button size="sm" onClick={() => setEditing(true)}>
                    이번 실행만 고치기 (프롬프트 항목 단위)
                  </Button>
                )}
              </div>
            )}
          </>
        ) : (
          <Spinner className="h-4 w-4 text-gray-400" />
        )}
      </div>

      {open && (
        <ProfileGenerator
          product={product}
          initialPhotos={currentPhotos}
          intro="새 제품의 공식 사진을 올리면(정면·뒷면·측면·사용 상태 등 여러 각도) AI가 사진마다 자리를 정하고 제품 규칙을 씁니다. 위의 제품명·컬러·Pod 스펙도 함께 봅니다. 사진이 부족하거나 흐리면 경고합니다."
          onGenerated={(result) => {
            onGenerated(result);
            setOpen(false);
          }}
          onCancel={() => setOpen(false)}
        />
      )}

      {warnings.length > 0 && (
        <ul className="space-y-0.5 rounded-lg bg-warning-soft p-3 text-xs text-warning">
          <li className="font-medium">AI가 사진을 보고 남긴 경고</li>
          {warnings.map((warning) => (
            <li key={warning}>⚠ {warning}</li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
