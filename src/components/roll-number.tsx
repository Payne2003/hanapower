"use client";
import * as React from "react";

/**
 * Số "lăn" như bản mẫu (js/motion.js → rollNumber): mỗi chữ số chạy từ 0 tới giá trị cuối.
 * Chữ số cuối là chữ thật trong DOM; các hàng trượt chỉ là nội dung giả (::before) nên đọc/kiểm tra văn bản vẫn đúng.
 */
export function RollNumber({ value }: { value: React.ReactNode }) {
  if (typeof value !== "number" && typeof value !== "string") return <>{value}</>;
  const text = String(value);
  if (!/\d/.test(text) || text.length > 16) return <>{text}</>;
  let n = 0;
  return (
    <>
      {Array.from(text, (ch, i) => {
        if (!/\d/.test(ch)) return ch;
        const steps = Number(ch) || 10;
        const stagger = Math.min(n++, 7) * 16;
        return (
          <span key={i} className="fx-counter-digit">
            <span className="fx-counter-reel" style={{ "--steps": steps, "--d": `${80 + stagger}ms`, "--t": `${560 - stagger}ms` } as React.CSSProperties}>
              {ch}
              <span className="fx-counter-trail" aria-hidden>
                {Array.from({ length: steps }, (_, k) => <span key={k} data-digit={k} />)}
              </span>
            </span>
          </span>
        );
      })}
    </>
  );
}
