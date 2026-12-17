import { describe, expect, it } from "vitest";
import { filterRowsByDay } from "@/lib/python-excel";
import { validateStaffDeletion } from "@/lib/staff-delete";

describe("validateStaffDeletion", () => {
  const base = {
    actorId: "admin-1",
    targetId: "staff-2",
    canManageUsers: true,
    targetExistsInOrg: true,
    targetIsActiveAdmin: false,
    activeAdminCount: 1,
  };

  it("cho phép xóa nhân viên thông thường khi có quyền users.manage", () => {
    expect(validateStaffDeletion(base)).toEqual({ ok: true });
  });

  it("chặn nếu người gọi không có quyền users.manage", () => {
    const res = validateStaffDeletion({ ...base, canManageUsers: false });
    expect(res.ok).toBe(false);
  });

  it("chặn tự xóa tài khoản của chính mình", () => {
    const res = validateStaffDeletion({ ...base, targetId: "admin-1" });
    expect(res.ok).toBe(false);
  });

  it("chặn nếu nhân sự không thuộc doanh nghiệp", () => {
    const res = validateStaffDeletion({ ...base, targetExistsInOrg: false });
    expect(res.ok).toBe(false);
  });

  it("chặn xóa quản trị hệ thống cuối cùng đang hoạt động, nhưng cho xóa nếu còn ≥2 admin", () => {
    expect(validateStaffDeletion({ ...base, targetIsActiveAdmin: true, activeAdminCount: 1 }).ok).toBe(false);
    expect(validateStaffDeletion({ ...base, targetIsActiveAdmin: true, activeAdminCount: 2 })).toEqual({ ok: true });
  });
});

describe("filterRowsByDay", () => {
  const rows = [
    { id: 1, created_at: "2026-12-15T08:00:00Z" },
    { id: 2, created_at: "2026-12-16T09:30:00Z" },
    { id: 3, created_at: "2026-12-17T10:15:00Z" },
    { id: 4, created_at: "" },
  ];

  it("giữ nguyên danh sách nếu không truyền ngày lọc", () => {
    expect(filterRowsByDay(rows, {}, (r) => r.created_at)).toHaveLength(4);
  });

  it("lọc đúng 1 ngày cụ thể bằng ngay", () => {
    const res = filterRowsByDay(rows, { ngay: "2026-12-16" }, (r) => r.created_at);
    expect(res.map((r) => r.id)).toEqual([2]);
  });

  it("lọc đúng khoảng ngày bằng fromDay..toDay", () => {
    const res = filterRowsByDay(rows, { fromDay: "2026-12-16", toDay: "2026-12-17" }, (r) => r.created_at);
    expect(res.map((r) => r.id)).toEqual([2, 3]);
  });
});
