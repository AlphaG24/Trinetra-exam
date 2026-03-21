"use client";

import { useMemo } from "react";
import katex from "katex";

type MathTextProps = {
  text?: string | null;
  className?: string;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderMath(input: string) {
  const normalized = input
    .replace(/\\\[/g, "$$")
    .replace(/\\\]/g, "$$")
    .replace(/\\\(/g, "$")
    .replace(/\\\)/g, "$");
  const regex = /\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g;
  let lastIndex = 0;
  const parts: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = regex.exec(normalized))) {
    if (match.index > lastIndex) {
      const text = normalized.slice(lastIndex, match.index);
      parts.push(escapeHtml(text).replace(/\n/g, "<br />"));
    }
    if (match[1]) {
      parts.push(
        katex.renderToString(match[1], {
          displayMode: true,
          throwOnError: false,
          strict: "ignore"
        })
      );
    } else if (match[2]) {
      parts.push(
        katex.renderToString(match[2], {
          displayMode: false,
          throwOnError: false,
          strict: "ignore"
        })
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < normalized.length) {
    parts.push(escapeHtml(normalized.slice(lastIndex)).replace(/\n/g, "<br />"));
  }

  return parts.join("");
}

export function MathText({ text, className }: MathTextProps) {
  const html = useMemo(() => renderMath(text ?? ""), [text]);
  return <span className={className ?? "math-text"} dangerouslySetInnerHTML={{ __html: html }} />;
}
