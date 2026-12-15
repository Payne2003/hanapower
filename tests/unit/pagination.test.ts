import { describe, expect, it } from "vitest";
import { pageList } from "@/components/ui/pagination";

describe("pageList", () => {
  it("ít trang thì hiện hết", () => {
    expect(pageList(1, 3)).toEqual([1, 2, 3]);
  });
  it("trang giữa: có dấu … hai đầu", () => {
    expect(pageList(10, 20)).toEqual([1, "gap", 9, 10, 11, "gap", 20]);
  });
  it("trang đầu và cuối không thủng số", () => {
    expect(pageList(1, 20)).toEqual([1, 2, 3, 4, "gap", 20]);
    expect(pageList(20, 20)).toEqual([1, "gap", 17, 18, 19, 20]);
  });
});
