import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_EMOJIS,
  EMOJI_CATEGORIES,
  filterEmojis,
} from "@/app/(app)/tro-chuyen/emoji-library";
import {
  BUILTIN_GIFS,
  filterBuiltinGifs,
  GIF_CATEGORIES,
} from "@/app/(app)/tro-chuyen/gif-library";
import { config as middlewareConfig } from "@/middleware";

describe("thư viện biểu tượng HANA Connect", () => {
  it("có ít nhất 8 thư viện và giữ 😀 ở vị trí đầu tiên của Cảm xúc", () => {
    expect(EMOJI_CATEGORIES.length).toBeGreaterThanOrEqual(8);
    expect(EMOJI_CATEGORIES[0]?.id).toBe("cam-xuc");
    expect(EMOJI_CATEGORIES[0]?.items[0]?.char).toBe("😀");
    expect(ALL_EMOJIS.length).toBeGreaterThanOrEqual(200);
  });

  it("không trùng lặp ký tự giữa các thư viện để tránh lỗi React key", () => {
    const seen = new Set<string>();
    const dups: string[] = [];
    for (const item of ALL_EMOJIS) {
      if (seen.has(item.char)) dups.push(item.char);
      seen.add(item.char);
    }
    expect(dups).toEqual([]);
  });

  it("tìm kiếm được theo từ khóa tiếng Việt và tiếng Anh", () => {
    expect(filterEmojis("vỗ tay").some((i) => i.char === "👏")).toBe(true);
    expect(filterEmojis("vo tay").some((i) => i.char === "👏")).toBe(true);
    expect(filterEmojis("youtube").some((i) => i.char === "📺")).toBe(true);
    expect(filterEmojis("deadline").some((i) => i.char === "⏰")).toBe(true);
    expect(filterEmojis("   ")).toEqual([]);
  });
});

describe("thư viện GIF động offline", () => {
  it("có đầy đủ nhóm và tệp GIF89a hợp lệ trên ổ đĩa", () => {
    expect(GIF_CATEGORIES.map((c) => c.id)).toContain("tat-ca");
    expect(BUILTIN_GIFS.length).toBeGreaterThanOrEqual(16);

    const ids = new Set<string>();
    const files = new Set<string>();
    const root = process.cwd();

    for (const gif of BUILTIN_GIFS) {
      expect(ids.has(gif.id)).toBe(false);
      expect(files.has(gif.file)).toBe(false);
      ids.add(gif.id);
      files.add(gif.file);

      const fullPath = join(root, "public", "gifs", gif.file);
      const st = statSync(fullPath);
      expect(st.size).toBeGreaterThan(100);
      expect(st.size).toBeLessThan(100 * 1024);

      const head = readFileSync(fullPath).subarray(0, 6).toString("ascii");
      expect(head).toBe("GIF89a");
    }
  });

  it("lọc GIF theo nhóm và từ khóa chính xác", () => {
    expect(filterBuiltinGifs("", "tat-ca")).toHaveLength(BUILTIN_GIFS.length);
    expect(filterBuiltinGifs("thả tim", "tat-ca").map((g) => g.id)).toContain("tha-tim");
    expect(filterBuiltinGifs("", "cong-viec").every((g) => g.category === "cong-viec")).toBe(true);
    expect(filterBuiltinGifs("deadline", "chuc-mung")).toEqual([]);
  });

  it("middleware bỏ qua đường dẫn gifs/ và đuôi .gif", () => {
    const pattern = middlewareConfig.matcher[0];
    expect(pattern).toContain("gifs/");
    expect(pattern).toContain("gif");
  });
});
