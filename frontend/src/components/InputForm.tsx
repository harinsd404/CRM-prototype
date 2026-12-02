import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import { useLatestRequest, useLeaveGuard } from "../hooks";
import {
  MAX_EXTRA_PRODUCT_IMAGES,
  MOOD_LABELS,
  type Mood,
  type PageImportResult,
  type ProductProfile,
  type ProfileResult,
  type RunInput,
  type RunState,
  type Template,
  type TemplatePod,
  type TemplateSummary,
} from "../types";
import ColorLineupField from "./ColorLineupField";
import PodsField, { podsValid } from "./PodsField";
import ProductImagesField, { type VisiblePhoto } from "./ProductImagesField";
import ProfileField from "./ProfileField";
import ProductPageImport from "./ProductPageImport";
import ProfileGenerator, { MAX_PROFILE_IMAGES } from "./ProfileGenerator";
import { ErrorText } from "./ErrorMessage";
import { confirmAction } from "./ConfirmDialog";

interface Props {
  initial: RunInput | null; // 다시 시작하기·다른 페르소나로: 그 실행의 입력을 채워 둔다
  onCreated: (run: RunState) => void;
}

const fieldClass = "mt-1 w-full rounded-lg border bg-white p-2.5 text-sm";

// RunInput에서 pods는 따로(PodsField의 rows) 관리한다. 끈 Pod도 다시 켤 수 있게 남겨 두기 위해서다
type Fields = Omit<RunInput, "pods">;

const EMPTY: Fields = {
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

const DRAFT_KEY = "crm-input-draft";
type Draft = { fields: Fields; rows: TemplatePod[]; profileSource: string; savedAt: number };

function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

function writeDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    return;
  }
}

const toRows = (template: Template): TemplatePod[] => template.pods.map((pod) => ({ ...pod }));

type Baseline = { images: Record<string, string | null>; extras: string[]; label: string };

// 배정된 사진을 입력 형식으로: 프로필의 모든 자리를 적는다 (사진이 없는 자리 = null, assets의 Fold 사진을 쓰지 않게)
const slotImages = (profile: ProductProfile, images: Record<string, string>) =>
  Object.fromEntries(profile.photo_slots.map((slot) => [slot.key, images[slot.key] ?? null]));

const templateBaseline = (template: Template, fallback: ProductProfile): Baseline => ({
  images: slotImages(template.profile ?? fallback, template.product_images),
  extras: [...template.extra_product_images],
  label: "템플릿 사진",
});

export default function InputForm({ initial, onCreated }: Props) {
  const [fields, setFields] = useState<Fields>(() => (initial ? { ...EMPTY, ...initial } : EMPTY));
  const [rows, setRows] = useState<TemplatePod[]>(() => initial?.pods.map((pod) => ({ ...pod, enabled: true })) ?? []);
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [template, setTemplate] = useState<Template | null>(null); // 불러온 템플릿 (되돌리기용)
  const [defaultProfile, setDefaultProfile] = useState<ProductProfile | null>(null); // Fold (프로필이 없을 때)
  const [baseline, setBaseline] = useState<Baseline | null>(null); // 사진 칸의 '되돌리기' 기준
  const [profileSource, setProfileSource] = useState(initial?.profile ? "이전 실행의 규칙" : "기본 (Galaxy Z Fold)");
  const [profileWarnings, setProfileWarnings] = useState<string[]>([]); // AI가 사진을 보고 남긴 경고
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(() => (initial ? null : readDraft()));
  const startValue = useRef(JSON.stringify({ fields, rows }));
  const dirty = JSON.stringify({ fields, rows }) !== startValue.current;

  useEffect(() => {
    if (dirty && !draft) writeDraft({ fields, rows, profileSource, savedAt: Date.now() });
  }, [dirty, draft, fields, rows, profileSource]);
  useLeaveGuard(dirty && draft ? "입력한 내용이 저장되지 않았습니다. 이동할까요?" : null);

  // 템플릿을 연달아 고르면 마지막 것만 채운다 (늦게 온 앞 템플릿이 덮지 않게)
  const templateRequest = useLatestRequest();
  const restoreDraft = async () => {
    if (!draft) return;
    setFields({ ...EMPTY, ...draft.fields });
    setRows(draft.rows);
    setProfileSource(draft.profileSource);
    setDraft(null);
    if (draft.fields.template_id == null) return;
    const signal = templateRequest.next();
    try {
      const loaded = await api.getTemplate(draft.fields.template_id, signal);
      const fold = defaultProfile ?? (await api.defaultProfile(signal));
      setTemplate(loaded);
      setBaseline(templateBaseline(loaded, fold));
    } catch (err) {
      if (!signal.aborted) setError((err as Error).message);
    }
  };
  const discardDraft = () => {
    writeDraft(null);
    setDraft(null);
  };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.listTemplates().then(setTemplates, (e: Error) => setError(e.message));
    Promise.all([
      api.defaultProfile(signal),
      // 다른 페르소나로 만들 때도 템플릿 내용으로 되돌릴 수 있게 그 템플릿을 불러 둔다
      initial?.template_id != null ? api.getTemplate(initial.template_id, signal).catch(() => null) : null,
    ]).then(([fold, loaded]) => {
      if (signal.aborted) return;
      setDefaultProfile(fold);
      if (loaded) {
        setTemplate(loaded);
        setBaseline(templateBaseline(loaded, fold));
        setProfileSource(`템플릿 '${loaded.name}'`);
      }
    }, (e: Error) => !signal.aborted && setError(e.message));
    return () => controller.abort();
  }, [initial]);

  const profile = fields.profile ?? defaultProfile;
  // 템플릿 없이 새 제품: 규칙이 아직 없으니 Fold 사진 자리 대신 '사진 올리고 AI로 규칙 만들기'를 보여 준다.
  // 예전 실행(프로필 없이 Fold로 만든 것)을 다시 시작할 때는 그대로 Fold로 둔다
  const legacyFold = !!initial && !initial.profile;
  const newProduct = !fields.profile && fields.template_id == null && !legacyFold;

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((prev) => ({ ...prev, [key]: value }));

  const touched = fields.product_name.trim() !== "" || rows.length > 0;

  // 템플릿 적용: 제품명·컬러·Pod를 템플릿 내용으로 채운다 (페르소나 등 타겟 정보는 그대로)
  const applyTemplate = async (id: number | null) => {
    if (
      touched &&
      !(await confirmAction("지금 입력한 제품 정보와 Pod를 템플릿 내용으로 바꿉니다.", { confirmLabel: "템플릿으로 바꾸기" }))
    )
      return;
    setError(null);
    const signal = templateRequest.next();
    if (id === null) {
      // 새 제품으로: 템플릿의 규칙·사진도 비운다 (사진을 올리고 AI로 다시 만든다)
      setTemplate(null);
      setBaseline(null);
      setProfileWarnings([]);
      setFields((prev) => ({
        ...prev,
        template_id: null,
        profile_version: null,
        profile: null,
        product_images: {},
        extra_product_images: [],
      }));
      return;
    }
    try {
      const loaded = await api.getTemplate(id, signal);
      const base = templateBaseline(loaded, defaultProfile ?? (await api.defaultProfile(signal)));
      setTemplate(loaded);
      setBaseline(base);
      setProfileSource(`템플릿 '${loaded.name}'`);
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
      setRows(toRows(loaded));
    } catch (err) {
      if (!signal.aborted) setError((err as Error).message);
    }
  };

  // AI가 새 제품 규칙을 만들면: 프로필·사진 배정을 채우고, 비어 있는 Pod 기본 연출도 채운다
  const applyGenerated = (result: ProfileResult) => {
    const images = slotImages(result.profile, result.product_images);
    setFields((prev) => ({
      ...prev,
      profile: result.profile,
      product_images: images,
      extra_product_images: result.extra_product_images,
    }));
    setBaseline({ images, extras: result.extra_product_images, label: "AI가 배정한 사진" });
    setProfileWarnings(result.warnings);
    setProfileSource("AI가 사진으로 만듦 (템플릿으로 저장하면 다음에 불러올 수 있음)");
    setRows((prev) =>
      prev.map((row) => (row.visual.trim() || !result.pod_visuals[row.name] ? row : { ...row, visual: result.pod_visuals[row.name] })),
    );
  };

  // 삼성닷컴 페이지에서 가져온 제품명·컬러·Pod 스펙을 채운다. 같은 이름의 Pod는 스펙만 바꾸고, Pod가 없으면 새로 만든다
  const applyPage = async (result: PageImportResult) => {
    if (
      touched &&
      !(await confirmAction("제품명·컬러와 같은 이름의 Pod 스펙을 페이지 내용으로 바꿉니다.", {
        confirmLabel: "페이지 내용으로 바꾸기",
      }))
    )
      return;
    setFields((prev) => ({
      ...prev,
      product_name: result.product_name || prev.product_name,
      colors: result.colors || prev.colors,
    }));
    const specs = Object.fromEntries(result.pods.map((pod) => [pod.name, pod.spec]));
    setRows((prev) =>
      prev.length > 0
        ? prev.map((row) => (specs[row.name.trim()] ? { ...row, spec: specs[row.name.trim()] } : row))
        : result.pods.map((pod) => ({ name: pod.name, key: pod.key, spec: pod.spec, visual: "", enabled: true })),
    );
  };

  // 페이지에서 가져온 사진: 새 제품이면 'AI로 제품 규칙 만들기' 사진으로, 아니면 추가 사진으로
  const [pagePhotos, setPagePhotos] = useState<string[]>([]);
  const addPagePhotos = (names: string[]) => {
    if (newProduct) setPagePhotos((prev) => [...prev, ...names].slice(0, MAX_PROFILE_IMAGES));
    else set("extra_product_images", [...(fields.extra_product_images ?? []), ...names].slice(0, MAX_EXTRA_PRODUCT_IMAGES));
  };

  // AI 생성의 첫 후보: 지금 사진 칸에 있는 올린 사진들
  const [visiblePhotos, setVisiblePhotos] = useState<VisiblePhoto[]>([]);
  useEffect(() => {
    if (newProduct) setVisiblePhotos([]); // 사진 칸이 없을 때는 컬러 뽑기 후보도 비운다
  }, [newProduct]);
  const currentPhotos = [
    ...Object.values(fields.product_images ?? {}).filter((name): name is string => !!name),
    ...(fields.extra_product_images ?? []),
  ];

  const usedPods = rows.filter((row) => row.enabled && row.name.trim());
  const canSubmit = podsValid(rows) && usedPods.some((row) => row.spec.trim());

  // 시작에 필요한데 비어 있는 것 (화면 위에서 아래 순서). 버튼 옆에 늘 보여 주고, 누르면 첫 칸으로 데려간다.
  // 브라우저 기본 검사(required)는 칸에 포커스만 가서 무엇이 문제인지 알기 어려웠다 (QA)
  const missing: { label: string; id: string }[] = [
    ...(fields.persona.trim() ? [] : [{ label: "타겟 페르소나", id: "field-persona" }]),
    ...(fields.product_name.trim() ? [] : [{ label: "제품명", id: "field-product" }]),
    ...(fields.colors.trim() ? [] : [{ label: "컬러 라인업", id: "field-colors" }]),
    ...(canSubmit ? [] : [{ label: "Pod 스펙(체크한 Pod 중 하나 이상)", id: "field-pods" }]),
    ...(newProduct ? [{ label: "제품 규칙 — 사진을 올리고 'AI로 제품 규칙 만들기'", id: "field-photos" }] : []),
  ];

  const submit = async (e: FormEvent) => {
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
    setBusy(true);
    setError(null);
    try {
      const pods = usedPods.map(({ name, key, spec, visual }) => ({ name: name.trim(), key: key.trim(), spec, visual }));
      const created = await api.createRun({ ...fields, pods });
      writeDraft(null);
      startValue.current = JSON.stringify({ fields, rows });
      onCreated(created);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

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
            {templates?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · Pod {t.pod_count}개
              </option>
            ))}
          </select>
        </label>
      </div>
      {draft && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="flex-1">
            {new Date(draft.savedAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })}에 임시 저장된 입력
            {draft.fields.product_name ? ` (${draft.fields.product_name})` : ""}이 있습니다.
          </p>
          <button
            type="button"
            onClick={restoreDraft}
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
          >
            불러오기
          </button>
          <button
            type="button"
            onClick={discardDraft}
            className="rounded-lg border bg-white px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-100"
          >
            버리기
          </button>
        </div>
      )}
      {!touched && (
        <p className="rounded-lg bg-primary-soft px-4 py-3 text-sm text-gray-700">
          새 제품은 아래 <b>삼성닷컴 제품 페이지로 시작하기</b>에 주소를 넣으면 제품명·컬러·Pod 스펙과 사진 후보가 채워집니다.
          이미 만든 제품이면 오른쪽 위 <b>제품 템플릿</b>을 고르세요.
        </p>
      )}

      <ProductPageImport
        podNames={rows.filter((row) => row.enabled && row.name.trim()).map((row) => row.name.trim())}
        onApply={applyPage}
        onPhotos={addPagePhotos}
        maxPhotos={
          newProduct
            ? MAX_PROFILE_IMAGES - pagePhotos.length
            : MAX_EXTRA_PRODUCT_IMAGES - (fields.extra_product_images ?? []).length
        }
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
          <select
            value={fields.mood}
            onChange={(e) => set("mood", e.target.value as Mood)}
            className={`${fieldClass} md:max-w-xs`}
          >
            {(Object.keys(MOOD_LABELS) as Mood[]).map((mood) => (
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
          <ColorLineupField value={fields.colors} onChange={(colors) => set("colors", colors)} photos={visiblePhotos} />
        </div>
      </div>

      <div id="field-pods">
        <PodsField rows={rows} onChange={setRows} onReset={template ? () => setRows(toRows(template)) : undefined} />
      </div>

      <ProfileField
        profile={profile}
        source={profileSource}
        product={{
          product_name: fields.product_name,
          colors: fields.colors,
          pods: usedPods.map((row) => ({ name: row.name.trim(), spec: row.spec })),
        }}
        currentPhotos={currentPhotos}
        onGenerated={applyGenerated}
        warnings={profileWarnings}
        newProduct={newProduct}
        onEdit={
          profile
            ? (edited) => {
                setFields((prev) => ({ ...prev, profile: edited }));
                setProfileSource("이번 실행에서 고침 (템플릿에는 저장되지 않음)");
              }
            : undefined
        }
      />

      {newProduct ? (
        <fieldset id="field-photos" className="space-y-2">
          <legend className="text-sm font-medium">제품 사진 — ③ 이미지를 만들 때 제품 모양·색의 기준으로 함께 보냄</legend>
          <ProfileGenerator
            product={{
              product_name: fields.product_name,
              colors: fields.colors,
              pods: usedPods.map((row) => ({ name: row.name.trim(), spec: row.spec })),
            }}
            initialPhotos={pagePhotos}
            onGenerated={applyGenerated}
            intro="제품 공식 사진을 자유롭게 올려 주세요 (정면·뒷면·측면·착용/사용 모습·컬러 라인업 등 여러 각도). AI가 사진마다 자리를 정하고, 이 제품에 맞는 제품 규칙(기기 묘사·제품 상태)을 씁니다. 만든 뒤에는 자리별로 사진을 바꾸거나 더 올릴 수 있습니다."
          />
        </fieldset>
      ) : (
        <ProductImagesField
          value={fields.product_images ?? {}}
          onChange={(value) => set("product_images", value)}
          extras={fields.extra_product_images ?? []}
          onExtrasChange={(value) => set("extra_product_images", value)}
          baseline={baseline}
          profile={fields.profile ?? null}
          foldPhotos={!fields.profile || fields.profile.device_noun.trim() === defaultProfile?.device_noun}
          onVisiblePhotos={setVisiblePhotos}
        />
      )}

      {error && <div className="text-sm text-danger"><ErrorText message={error} /></div>}
      <div className="flex items-center gap-3">
        <button
          disabled={busy}
          className={`rounded-lg px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40 ${
            missing.length > 0 ? "bg-gray-400 hover:bg-gray-500" : "bg-primary hover:bg-primary-hover active:bg-primary-pressed"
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
