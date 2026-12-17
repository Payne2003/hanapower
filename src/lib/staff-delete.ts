export interface StaffDeleteCheckInput {
  actorId: string;
  targetId: string;
  canManageUsers: boolean;
  targetExistsInOrg: boolean;
  targetIsActiveAdmin: boolean;
  activeAdminCount: number;
}

export type StaffDeleteCheckResult =
  | { ok: true }
  | { ok: false; error: string };

/** Kiểm tra các điều kiện an toàn trước khi xóa vĩnh viễn một nhân sự. */
export function validateStaffDeletion(input: StaffDeleteCheckInput): StaffDeleteCheckResult {
  if (!input.canManageUsers) {
    return { ok: false, error: "Chỉ quản trị hệ thống được xóa vĩnh viễn nhân sự." };
  }
  if (input.actorId === input.targetId) {
    return { ok: false, error: "Không thể tự xóa tài khoản của chính bạn." };
  }
  if (!input.targetExistsInOrg) {
    return { ok: false, error: "Không tìm thấy nhân sự trong doanh nghiệp." };
  }
  if (input.targetIsActiveAdmin && input.activeAdminCount <= 1) {
    return { ok: false, error: "Không thể xóa quản trị hệ thống cuối cùng đang hoạt động." };
  }
  return { ok: true };
}
