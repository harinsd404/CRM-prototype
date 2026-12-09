"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MAX_EXTRA_PRODUCT_IMAGES, MOODS, MOOD_LABELS, type Mood } from "@/entities/run";
import { useCreateAndStartRun } from "@/features/create-run";
import { MAX_PROFILE_IMAGES, ProfileGenerator } from "@/features/generate-profile";
import { ProductPageImport } from "@/features/import-product-page";
import { errorMessage } from "@/shared/api";
import { getDefaultProfileQueryOptions, useDefaultProfile } from "@/shared/api/generated/endpoints/profiles/profiles";
import { getGetTemplateQueryOptions, useGetTemplate, useListTemplates } from "@/shared/api/generated/endpoints/templates/templates";
import type { PageImportResult, ProfileResult, RunInput } from "@/shared/api/generated/model";
import { useLeaveGuard } from "@/shared/lib";
import { Button, ErrorText, confirmAction } from "@/shared/ui";
import { readDraft, writeDraft, type ProfileSource } from "../model/draft";
import {
  fieldsFrom,
  podsValid,
  rowsFrom,
  slotImages,
  templateBaseline,
  templateRows,
  type Baseline,
  type Fields,
  type PodRow,
} from "../model/form";
import { usePhotoSlots, visiblePhotos } from "../model/photos";
import { ColorLineupField } from "./color-lineup-field";
import { PodsField } from "./pods-field";
import { ProductImagesField } from "./product-images-field";
import { ProfileField } from "./profile-field";

const fieldClass = "mt-1 w-full rounded-lg border bg-white p-2.5 text-sm";

const NEW_PRODUCT_INTRO =
  "제품 공식 사진을 자유롭게 올려 주세요 (정면·뒷면·측면·착용/사용 모습·컬러 라인업 등 여러 각도). AI가 사진마다 자리를 정하고, 이 제품에 맞는 제품 규칙(기기 묘사·제품 상태)을 씁니다. 만든 뒤에는 자리별로 사진을 바꾸거나 더 올릴 수 있습니다.";

export function InputForm({ initial }: { initial: RunInput | null }) {
  const client = useQueryClient();
  const [fields, setFields] = useState<Fields>(() => fieldsFrom(initial));
  const [rows, setRows] = useState<PodRow[]>(() => rowsFrom(initial));
  const [templateRefId, setTemplateRefId] = useState<number | null>(initial?.template_id ?? null);
  const [aiBaseline, setAiBaseline] = useState<Baseline | null>(null);
  const [profileSource, setProfileSource] = useState<ProfileSource>(() =>
    initial?.template_id != null
      ? { kind: "template" }
      : { kind: "text", text: initial?.profile ? "이전 실행의 규칙" : "기본 (Galaxy Z Fold)" },
  );
  const [profileWarnings, setProfileWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => (initial ? null : readDraft()));
  const [pagePhotos, setPagePhotos] = useState<string[]>([]);
  const currentKey = JSON.stringify({ fields, rows });
  const [startKey, setStartKey] = useState(currentKey);
  const dirty = currentKey !== startKey;
  const templateRequest = useRef(0);

  const templates = useListTemplates();
  const fold = useDefaultProfile().data ?? null;
  const template = useGetTemplate(templateRefId ?? 0, { query: { enabled: templateRefId != null } }).data ?? null;
  const baseline = aiBaseline ?? (template && fold ? templateBaseline(template, fold) : null);
  const sourceText =
    profileSource.kind === "template" ? (template ? `템플릿 '${template.name}'` : "템플릿") : profileSource.text;

  const create = useCreateAndStartRun(() => {
    writeDraft(null);
    setStartKey(currentKey);
  });

  useEffect(() => {
    if (dirty && !draft) writeDraft({ fields, rows, profileSource, savedAt: Date.now() });
  }, [dirty, draft, fields, rows, profileSource]);
  useLeaveGuard(dirty && draft ? "입력한 내용이 저장되지 않았습니다. 이동할까요?" : null);

  const restoreDraft = () => {
    if (!draft) return;
    setFields(fieldsFrom({ ...draft.fields, pods: [] }));
    setRows(draft.rows);
    setProfileSource(draft.profileSource);
    setTemplateRefId(draft.fields.template_id);
    setAiBaseline(null);
    setDraft(null);
  };
  const discardDraft = () => {
    writeDraft(null);
    setDraft(null);
  };

  const profile = fields.profile ?? fold;
  const legacyFold = !!initial && !initial.profile;
  const newProduct = !fields.profile && fields.template_id == null && !legacyFold;
  const foldPhotos = !fields.profile || fields.profile.device_noun.trim() === fold?.device_noun;
  const { slots } = usePhotoSlots(fields.profile, foldPhotos);
  const photos = newProduct ? [] : visiblePhotos(slots, fields.product_images, fields.extra_product_images);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((prev) => ({ ...prev, [key]: value }));
  const touched = fields.product_name.trim() !== "" || rows.length > 0;

  const applyTemplate = async (id: number | null) => {
    if (
      touched &&
      !(await confirmAction("지금 입력한 제품 정보와 Pod를 템플릿 내용으로 바꿉니다.", { confirmLabel: "템플릿으로 바꾸기" }))
    )
      return;
    setError(null);
    const seq = ++templateRequest.current;
    if (id === null) {
      setTemplateRefId(null);
      setAiBaseline(null);
      setProfileWarnings([]);
      setFields((prev) => ({ ...prev, template_id: null, profile_version: null, profile: null, product_images: {}, extra_product_images: [] }));
      return;
    }
    try {
      const loaded = await client.fetchQuery(getGetTemplateQueryOptions(id));
      const base = templateBaseline(loaded, await client.fetchQuery(getDefaultProfileQueryOptions()));
      if (seq !== templateRequest.current) return;
      setTemplateRefId(loaded.id);
      setAiBaseline(null);
      setProfileSource({ kind: "template" });
      setFields((prev) => ({
        ...prev,
        template_id: loaded.id,
        product_name: loaded.product_name,
        colors: loaded.colors,
        product_images: base.images,
        extra_product_images: base.extras,
        profile: loaded.profile,
        profile_version: loaded.profile_version,
      }));
      setRows(templateRows(loaded));
    } catch (err) {
      if (seq === templateRequest.current) setError(errorMessage(err));
    }
  };

  const applyGenerated = (result: ProfileResult) => {
    const images = slotImages(result.profile, result.product_images);
    setFields((prev) => ({ ...prev, profile: result.profile, product_images: images, extra_product_images: result.extra_product_images }));
    setAiBaseline({ images, extras: result.extra_product_images, label: "AI가 배정한 사진" });
    setProfileWarnings(result.warnings);
    setProfileSource({ kind: "text", text: "AI가 사진으로 만듦 (템플릿으로 저장하면 다음에 불러올 수 있음)" });
    setRows((prev) =>
      prev.map((row) => (row.visual.trim() || !result.pod_visuals[row.name] ? row : { ...row, visual: result.pod_visuals[row.name] })),
    );
  };

  const applyPage = async (result: PageImportResult) => {
    if (
      touched &&
      !(await confirmAction("제품명·컬러와 같은 이름의 Pod 스펙을 페이지 내용으로 바꿉니다.", { confirmLabel: "페이지 내용으로 바꾸기" }))
    )
      return;
    setFields((prev) => ({ ...prev, product_name: result.product_name || prev.product_name, colors: result.colors || prev.colors }));
    const specs = Object.fromEntries(result.pods.map((pod) => [pod.name, pod.spec]));
    setRows((prev) =>
      prev.length > 0
        ? prev.map((row) => (specs[row.name.trim()] ? { ...row, spec: specs[row.name.trim()] } : row))
        : result.pods.map((pod) => ({ name: pod.name, key: pod.key, spec: pod.spec, visual: "", enabled: true })),
    );
  };

  const addPagePhotos = (names: string[]) => {
    if (newProduct) setPagePhotos((prev) => [...prev, ...names].slice(0, MAX_PROFILE_IMAGES));
    else set("extra_product_images", [...fields.extra_product_images, ...names].slice(0, MAX_EXTRA_PRODUCT_IMAGES));
  };

  const currentPhotos = [
    ...Object.values(fields.product_images).filter((name): name is string => !!name),
    ...fields.extra_product_images,
  ];
  const usedPods = rows.filter((row) => row.enabled && row.name.trim());
  const product = {
    product_name: fields.product_name,
    colors: fields.colors,
    pods: usedPods.map((row) => ({ name: row.name.trim(), spec: row.spec })),
  };
  const canSubmit = podsValid(rows) && usedPods.some((row) => row.spec.trim());

  const missing: { label: string; id: string }[] = [
    ...(fields.persona.trim() ? [] : [{ label: "타겟 페르소나", id: "field-persona" }]),
    ...(fields.product_name.trim() ? [] : [{ label: "제품명", id: "field-product" }]),
    ...(fields.colors.trim() ? [] : [{ label: "컬러 라인업", id: "field-colors" }]),
    ...(canSubmit ? [] : [{ label: "Pod 스펙(체크한 Pod 중 하나 이상)", id: "field-pods" }]),
    ...(newProduct ? [{ label: "제품 규칙 — 사진을 올리고 'AI로 제품 규칙 만들기'", id: "field-photos" }] : []),
  ];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (missing.length > 0) {
      setError(`시작하려면 먼저 채워 주세요: ${missing.map((m) => m.label).join(", ")}`);
      const target = document.getElementById(missing[0].id);
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      const field =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
          ? target
          : target?.querySelector<HTMLElement>("input, textarea, select");
      field?.focus({ preventScroll: true });
      return;
    }
    setError(null);
    const pods = usedPods.map(({ name, key, spec, visual }) => ({ name: name.trim(), key: key.trim(), spec, visual }));
    create.mutate({ ...fields, pods });
  };

  const busy = create.isPending || create.isSuccess;
  const shownError = error ?? create.error?.message ?? null;

  return (
    <form onSubmit={submit} noValidate className="space-y-5 rounded-xl border bg-white p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="font-semibold">입력 데이터</h2>
        <label className="block min-w-64">
          <span className="text-sm font-medium">제품 템플릿</span>
          <select
            value={fields.template_id ?? ""}
            onChange={(e) => applyTemplate(e.target.value ? Number(e.target.value) : null)}
            className={fieldClass}
          >
            <option value="">새 제품 (사진으로 규칙 만들기)</option>
            {templates.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · Pod {t.pod_count}개
              </option>
            ))}
          </select>
        </label>
      </div>
      {templates.error && (
        <div className="text-sm text-danger">
          <ErrorText message={templates.error.message} />
        </div>
      )}
      {draft && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="flex-1">
            {new Date(draft.savedAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })}에 임시 저장된 입력
            {draft.fields.product_name ? ` (${draft.fields.product_name})` : ""}이 있습니다.
          </p>
          <Button size="sm" variant="primary" onClick={restoreDraft} className="py-1.5">
            불러오기
          </Button>
          <Button size="sm" onClick={discardDraft} className="py-1.5">
            버리기
          </Button>
        </div>
      )}
      {!touched && (
        <p className="rounded-lg bg-primary-soft px-4 py-3 text-sm text-gray-700">
          새 제품은 아래 <b>삼성닷컴 제품 페이지로 시작하기</b>에 주소를 넣으면 제품명·컬러·Pod 스펙과 사진 후보가 채워집니다. 이미 만든
          제품이면 오른쪽 위 <b>제품 템플릿</b>을 고르세요.
        </p>
      )}

      <ProductPageImport
        podNames={usedPods.map((row) => row.name.trim())}
        onApply={applyPage}
        onPhotos={addPagePhotos}
        maxPhotos={newProduct ? MAX_PROFILE_IMAGES - pagePhotos.length : MAX_EXTRA_PRODUCT_IMAGES - fields.extra_product_images.length}
        photoTarget={newProduct ? "아래 '제품 사진'" : "추가 사진"}
        defaultOpen={!touched && fields.template_id == null}
      />

      <div className="grid gap-4 md:grid-cols-4">
        <label className="block">
          <span className="text-sm font-medium">타겟 구분</span>
          <input value={fields.target_id} onChange={(e) => set("target_id", e.target.value)} required className={fieldClass} />
          <span className="mt-1 block text-xs text-gray-500">타겟 번호(P1, P2…). 저장 파일 이름에 붙습니다.</span>
        </label>
        <label className="block md:col-span-3">
          <span className="text-sm font-medium">소구 강도 (무드)</span>
          <select value={fields.mood} onChange={(e) => set("mood", e.target.value as Mood)} className={`${fieldClass} md:max-w-xs`}>
            {MOODS.map((mood) => (
              <option key={mood} value={mood}>
                {mood} · {MOOD_LABELS[mood].name}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-gray-500">{MOOD_LABELS[fields.mood].guide}. 카피 톤과 이미지 연출에 반영됩니다.</span>
        </label>
      </div>

      <label className="block">
        <span className="text-sm font-medium">
          타겟 페르소나 (관심사) <span className="text-danger">*</span>
        </span>
        <textarea
          id="field-persona"
          value={fields.persona}
          onChange={(e) => set("persona", e.target.value)}
          rows={2}
          required
          placeholder="예: 콘텐츠 소비형 — 이동 중 영상·웹툰을 큰 화면으로 즐기는 20대"
          className={fieldClass}
        />
      </label>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className="text-sm font-medium">제품명 (공식 표기 — 영문명이 있으면 영문)</span>
          <input
            id="field-product"
            value={fields.product_name}
            onChange={(e) => set("product_name", e.target.value)}
            required
            className={fieldClass}
          />
        </label>
        <div id="field-colors" className="md:col-span-2">
          <ColorLineupField value={fields.colors} onChange={(colors) => set("colors", colors)} photos={photos} />
        </div>
      </div>

      <div id="field-pods">
        <PodsField rows={rows} onChange={setRows} onReset={template ? () => setRows(templateRows(template)) : undefined} />
      </div>

      <ProfileField
        profile={profile}
        source={sourceText}
        product={product}
        currentPhotos={currentPhotos}
        onGenerated={applyGenerated}
        warnings={profileWarnings}
        newProduct={newProduct}
        onEdit={
          profile
            ? (edited) => {
                setFields((prev) => ({ ...prev, profile: edited }));
                setProfileSource({ kind: "text", text: "이번 실행에서 고침 (템플릿에는 저장되지 않음)" });
              }
            : undefined
        }
      />

      {newProduct ? (
        <fieldset id="field-photos" className="space-y-2">
          <legend className="text-sm font-medium">제품 사진 — ③ 이미지를 만들 때 제품 모양·색의 기준으로 함께 보냄</legend>
          <ProfileGenerator product={product} initialPhotos={pagePhotos} onGenerated={applyGenerated} intro={NEW_PRODUCT_INTRO} />
        </fieldset>
      ) : (
        <ProductImagesField
          value={fields.product_images}
          onChange={(value) => set("product_images", value)}
          extras={fields.extra_product_images}
          onExtrasChange={(value) => set("extra_product_images", value)}
          baseline={baseline}
          profile={fields.profile}
          foldPhotos={foldPhotos}
        />
      )}

      {shownError && (
        <div className="text-sm text-danger">
          <ErrorText message={shownError} />
        </div>
      )}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className={`rounded-lg px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40 ${
            missing.length > 0 ? "bg-gray-350 hover:bg-gray-450" : "bg-primary hover:bg-primary-hover active:bg-primary-pressed"
          }`}
        >
          {busy ? "만드는 중…" : "시작하기"}
        </button>
        <p className="text-xs text-gray-500">
          {missing.length > 0
            ? `아직 필요한 것: ${missing.map((m) => m.label).join(", ")}`
            : "시작하면 ① Pod 순서·레이아웃을 바로 만들고, ② 카피 → ③ 이미지 → ④ 최종 시안 순서로 진행합니다."}
        </p>
      </div>
    </form>
  );
}
