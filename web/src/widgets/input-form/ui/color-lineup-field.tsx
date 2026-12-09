"use client";

import { useState, type KeyboardEvent } from "react";
import { FULL_HEX, HEX_IN_TEXT, normalizeHex, parseColors, serializeColors, type ColorRow } from "@/entities/run";
import { Button, notifyUndo } from "@/shared/ui";
import { eyeDropper, guessName, uniqueName } from "../lib/color-math";
import type { VisiblePhoto } from "../model/photos";
import { PhotoColorPicker } from "./photo-color-picker";

interface Props {
  value: string;
  onChange: (value: string) => void;
  photos: VisiblePhoto[];
}

const nextWithoutHex = (list: ColorRow[], after: number) => {
  const i = list.findIndex((c, j) => j > after && !c.hex);
  return i === -1 ? null : i;
};

export function ColorLineupField({ value, onChange, photos }: Props) {
  const colors = parseColors(value);
  const [editingState, setEditing] = useState<number | "new" | null>(null);
  const editing = typeof editingState === "number" && editingState >= colors.length ? null : editingState;
  const [draft, setDraft] = useState<ColorRow>({ name: "", hex: "" });
  const [picker, setPicker] = useState<"add" | "draft" | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const EyeDropper = eyeDropper();

  const open = (next: number | "new") => {
    setEditing(next);
    setDraft(next === "new" ? { name: "", hex: "" } : colors[next]);
  };
  const close = () => setEditing(null);

  const hex = normalizeHex(draft.hex);
  const hexValid = !draft.hex.trim() || FULL_HEX.test(hex);
  const pasted = parseColors(draft.name);
  const multi = editing === "new" && pasted.length > 1;
  const name = draft.name.replace(HEX_IN_TEXT, "").replace(/,/g, "").trim();
  const duplicate = !multi && colors.some((c, i) => c.name === name && i !== editing);
  const canSave = multi || (!!name && hexValid && !duplicate);

  const save = () => {
    if (!canSave) return;
    if (multi) {
      const names = colors.map((c) => c.name);
      onChange(serializeColors([...colors, ...pasted.filter((row) => !names.includes(row.name))]));
      setDraft({ name: "", hex: "" });
      return;
    }
    const inline = draft.name.match(HEX_IN_TEXT);
    const row = { name, hex: FULL_HEX.test(hex) ? hex : inline ? normalizeHex(inline[1]) : "" };
    onChange(serializeColors(editing === "new" ? [...colors, row] : colors.map((c, i) => (i === editing ? row : c))));
    if (editing === "new") setDraft({ name: "", hex: "" });
    else close();
  };
  const remove = () => {
    if (typeof editing !== "number") return;
    onChange(serializeColors(colors.filter((_, i) => i !== editing)));
    close();
  };

  const pickFromScreen = async () => {
    if (!EyeDropper) return;
    try {
      const { sRGBHex } = await new EyeDropper().open();
      setDraft((d) => ({ ...d, hex: normalizeHex(sRGBHex) }));
    } catch {
      return;
    }
  };

  const enterSaves = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
  };

  return (
    <div className="block">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium">
          컬러 라인업 <span className="text-danger">*</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setTarget(nextWithoutHex(colors, -1));
            setPicker("add");
          }}
          className="rounded-lg bg-primary-soft px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary hover:text-white"
        >
          사진에서 컬러 뽑기
        </button>
      </div>
      <p className="mt-0.5 text-xs text-gray-500">
        사진 위 제품을 클릭할 때마다 컬러가 추가됩니다. 헥스는 이미지 생성 때 기준 톤으로만 쓰이고 배경·조명에 맞춰 조금씩 달라질 수
        있습니다. 카피에는 이름만 들어갑니다.
      </p>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-4">
        {colors.map((color, i) => (
          <button
            key={color.name}
            type="button"
            onClick={() => (editing === i ? close() : open(i))}
            className="group flex min-w-20 flex-col items-center gap-2"
            title="눌러서 고치기"
          >
            <Swatch hex={color.hex} selected={editing === i} />
            <span className="whitespace-nowrap text-sm">
              {color.name}
              {color.hex && <span className="text-gray-500">({color.hex})</span>}
            </span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => (editing === "new" ? close() : open("new"))}
          className="flex min-w-20 flex-col items-center gap-2 text-gray-400 hover:text-gray-600"
        >
          <span
            className={`flex h-16 w-16 items-center justify-center rounded-full border-2 border-dashed text-2xl ${
              editing === "new" ? "border-primary text-primary" : "border-gray-300"
            }`}
          >
            +
          </span>
          <span className="text-sm">직접 추가</span>
        </button>
      </div>

      {editing !== null && (
        <div className="mt-4 rounded-xl border bg-gray-50 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <Swatch hex={FULL_HEX.test(hex) ? hex : ""} size="h-12 w-12" />
            <label className="block min-w-40 flex-1">
              <span className="text-xs text-gray-500">
                컬러 이름{editing === "new" && " · 여러 개는 쉼표로 (예: 라벤더 #C8B6E2, 그라파이트)"}
              </span>
              <input
                autoFocus
                value={draft.name}
                onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                onKeyDown={enterSaves}
                placeholder="예: 라벤더"
                className="mt-1 w-full rounded-lg border bg-white p-2 text-sm"
              />
            </label>
            {!multi && (
              <>
                <div className="block w-32">
                  <label htmlFor="color-hex" className="text-xs text-gray-500">
                    헥스 (선택)
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="color-hex"
                      value={draft.hex}
                      onChange={(e) => setDraft((d) => ({ ...d, hex: e.target.value.trim() }))}
                      onBlur={() => draft.hex && setDraft((d) => ({ ...d, hex: normalizeHex(d.hex) }))}
                      onKeyDown={enterSaves}
                      placeholder="#RRGGBB"
                      className={`w-full rounded-lg border bg-white p-2 pr-9 font-mono text-xs ${hexValid ? "" : "border-danger text-danger"}`}
                    />
                    <label className="absolute right-1.5 top-1/2 h-6 w-6 -translate-y-1/2 cursor-pointer" title="색 고르기">
                      <span className="block h-full w-full rounded-full border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" />
                      <input
                        type="color"
                        aria-label="색 고르기"
                        value={FULL_HEX.test(hex) ? hex.toLowerCase() : "#cccccc"}
                        onChange={(e) => setDraft((d) => ({ ...d, hex: e.target.value.toUpperCase() }))}
                        className="absolute inset-0 cursor-pointer opacity-0"
                      />
                    </label>
                  </div>
                </div>
                {EyeDropper && (
                  <Button size="sm" onClick={pickFromScreen} className="py-2" title="화면의 아무 곳(아래 제품 사진 등)에서 색을 찍습니다">
                    스포이드
                  </Button>
                )}
                <Button size="sm" onClick={() => setPicker("draft")} className="py-2">
                  사진에서
                </Button>
              </>
            )}
          </div>
          <div className="mt-3 flex items-center gap-2 text-sm">
            {multi && <span className="text-xs text-gray-500">{pasted.length}개를 한 번에 추가합니다.</span>}
            {!hexValid && !multi && <span className="text-xs text-danger">헥스는 #RRGGBB 형식으로 적어 주세요.</span>}
            {duplicate && <span className="text-xs text-danger">같은 이름의 컬러가 이미 있습니다.</span>}
            <span className="flex-1" />
            {typeof editing === "number" && (
              <button type="button" onClick={remove} className="px-2 text-xs text-danger hover:underline">
                지우기
              </button>
            )}
            <Button size="sm" onClick={close}>
              {editing === "new" ? "닫기" : "취소"}
            </Button>
            <Button size="sm" variant="primary" onClick={save} disabled={!canSave}>
              {editing === "new" ? "추가" : "저장"}
            </Button>
          </div>
        </div>
      )}

      {picker === "add" && (
        <PhotoColorPicker
          photos={photos}
          title="사진에서 컬러 뽑기"
          hint={
            target !== null && colors[target]
              ? `제품 위를 클릭하면 '${colors[target].name}'에 색이 들어가고, 헥스가 빈 다음 컬러로 넘어갑니다.`
              : "제품 위를 클릭할 때마다 새 컬러가 추가됩니다. 이름은 아래에서 바로 고치세요. 아래 컬러를 누르면 그 컬러의 색을 바꿉니다."
          }
          onPick={(picked) => {
            if (target !== null && colors[target]) {
              const next = colors.map((c, j) => (j === target ? { ...c, hex: picked } : c));
              onChange(serializeColors(next));
              setTarget(nextWithoutHex(next, target));
            } else {
              const names = colors.map((c) => c.name);
              onChange(serializeColors([...colors, { name: uniqueName(guessName(picked), names), hex: picked }]));
            }
          }}
          onClose={() => setPicker(null)}
        >
          <div className="mt-3 flex flex-wrap gap-2">
            {colors.map((color, i) => (
              <span
                key={i}
                className={`flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2 ${target === i ? "border-primary bg-primary-soft" : "bg-white"}`}
              >
                <button
                  type="button"
                  onClick={() => setTarget(target === i ? null : i)}
                  title="이 컬러의 색을 사진에서 고르기"
                  aria-label={`${color.name} 색 고르기`}
                  className={`h-6 w-6 shrink-0 rounded-full ${target === i ? "ring-2 ring-primary" : "ring-1 ring-black/10"}`}
                  style={{ background: color.hex || "#D9D9D9" }}
                />
                <RenameInput
                  value={color.name}
                  taken={colors.filter((_, j) => j !== i).map((c) => c.name)}
                  onRename={(next) => onChange(serializeColors(colors.map((c, j) => (j === i ? { ...c, name: next } : c))))}
                />
                <span className="font-mono text-[11px] text-gray-400">{color.hex}</span>
                <button
                  type="button"
                  onClick={() => {
                    onChange(serializeColors(colors.filter((_, j) => j !== i)));
                    notifyUndo(`'${color.name}' 컬러를 지웠습니다.`, () => onChange(value));
                  }}
                  className="text-gray-400 hover:text-danger"
                  aria-label={`${color.name} 지우기`}
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setTarget(null)}
              className={`rounded-full border border-dashed px-3 py-1 text-xs ${
                target === null ? "border-primary bg-primary-soft text-primary" : "text-gray-500 hover:bg-gray-50"
              }`}
            >
              + 새 컬러로 추가
            </button>
          </div>
        </PhotoColorPicker>
      )}
      {picker === "draft" && (
        <PhotoColorPicker
          photos={photos}
          title={`사진에서 색 고르기 · ${name || "새 컬러"}`}
          hint="제품 위를 클릭하면 그 색을 씁니다."
          onPick={(picked) => {
            setDraft((d) => ({ ...d, hex: picked }));
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}

function RenameInput({ value, taken, onRename }: { value: string; taken: string[]; onRename: (name: string) => void }) {
  const [text, setText] = useState(value);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setText(value);
  }
  const commit = () => {
    const next = text.replace(HEX_IN_TEXT, "").replace(/,/g, "").trim();
    if (next && next !== value && !taken.includes(next)) onRename(next);
    else setText(value);
  };
  return (
    <input
      value={text}
      aria-label="컬러 이름"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      style={{ width: `${Math.max(2, text.length) + 0.6}em` }}
      className="rounded border border-transparent bg-transparent px-1 text-sm hover:border-gray-300 focus:border-primary focus:outline-none"
    />
  );
}

function Swatch({ hex, selected = false, size = "h-16 w-16" }: { hex: string; selected?: boolean; size?: string }) {
  return (
    <span
      className={`block shrink-0 rounded-full ${size} ${selected ? "ring-2 ring-primary ring-offset-2" : "ring-1 ring-black/10 group-hover:ring-black/25"}`}
      style={{ background: hex || "#D9D9D9" }}
    />
  );
}
