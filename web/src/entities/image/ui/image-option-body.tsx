"use client";

import { useState } from "react";
import { withBase } from "@/shared/api";
import type { ImageOption } from "@/shared/api/generated/model";
import { ImageLightbox } from "./image-lightbox";

export function ImageOptionBody({ content, title }: { content: ImageOption; title: string }) {
  const { brief } = content;
  const [zoomed, setZoomed] = useState(false);
  return (
    <>
      <div className="relative">
        <img
          src={withBase(content.image_url)}
          alt={brief.concept}
          style={{ aspectRatio: brief.ratio.replace(":", " / ") }}
          className="w-full rounded-lg bg-gray-100 object-cover"
        />
        <button
          type="button"
          onClick={() => setZoomed(true)}
          className="absolute right-2 bottom-2 rounded-full bg-gray-900/70 px-2.5 py-1 text-xs text-white hover:bg-gray-900"
        >
          ⤢ 크게 보기
        </button>
      </div>
      {zoomed && <ImageLightbox content={content} title={title} onClose={() => setZoomed(false)} />}
      <p className="font-medium">{brief.concept}</p>
      <p className="text-xs text-gray-500">
        {brief.image_type} · {brief.color} · {brief.ratio}
      </p>
      <details className="text-xs">
        <summary className="cursor-pointer text-gray-400 hover:text-gray-700">연출 자세히</summary>
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
          <dt className="text-gray-400">장면</dt>
          <dd>{brief.scene}</dd>
          <dt className="text-gray-400">소품</dt>
          <dd>{brief.props}</dd>
          <dt className="text-gray-400">구도</dt>
          <dd>{brief.composition}</dd>
          <dt className="text-gray-400">Safe Zone</dt>
          <dd>{brief.safe_zone}</dd>
        </dl>
      </details>
    </>
  );
}
