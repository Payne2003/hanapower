"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard, Clapperboard, FileText, Bell, MessagesSquare, Users, Settings, Menu, X, LogOut, UserPlus, Building2, Contact, Target,
  FileSignature, ScrollText, ShoppingCart, Package, Tags, Ruler, BookOpen, FolderKanban, Handshake, Wallet, CheckSquare, Network,
  BadgeCheck, CalendarCheck, Banknote, Briefcase, Layers, Megaphone, Factory, BarChart3, Search, Home, Plus, LayoutGrid, UserRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/page-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { avatarSrc } from "@/lib/avatar";

const ICONS = {
  dashboard: LayoutDashboard,
  videos: Clapperboard,
  reports: FileText,
  bell: Bell,
  chat: MessagesSquare,
  people: Users,
  settings: Settings,
  lead: UserPlus,
  account: Building2,
  contact: Contact,
  opportunity: Target,
  quote: FileSignature,
  contract: ScrollText,
  order: ShoppingCart,
  product: Package,
  category: Tags,
  unit: Ruler,
  pricebook: BookOpen,
  project: FolderKanban,
  freelancer: Handshake,
  finance: Wallet,
  task: CheckSquare,
  department: Network,
  position: BadgeCheck,
  attendance: CalendarCheck,
  payroll: Banknote,
  work: Briefcase,
  layers: Layers,
  source: Megaphone,
  industry: Factory,
  chart: BarChart3,
  search: Search,
  home: Home,
} as const;

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: number };
export type NavGroup = { label?: string; icon?: keyof typeof ICONS; items: NavItem[] };

type Props = {
  groups: NavGroup[];
  searchable?: boolean;
  orgName: string;
  userName: string;
  userId: string;
  avatarVersion: string | null;
  roleLabel: string;
  logoutAction: () => Promise<void>;
  children: React.ReactNode;
};

const groupKey = (i: number) => `nhom-${i}`;
const groupName = (g: NavGroup) => g.label ?? "Tổng quan";
const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

/**
 * Khung ứng dụng Soft UI (theo mẫu DL_SoftUI_Dashboard):
 * dock icon theo nhóm · menu con lõm liệt kê các mục · glass panel chứa thanh trên và nội dung.
 * Menu con luôn có đủ liên kết của mọi nhóm (nhãn "Điều hướng chính"); dock dùng để nhảy nhanh tới nhóm.
 */
export function AppNav({ groups, orgName, userName, userId, avatarVersion, roleLabel, logoutAction, searchable = false, children }: Props) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLElement>(null);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Ctrl/⌘ + K: tới ô tìm kiếm nhanh (như mẫu)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        const box = document.getElementById("tim-kiem-nhanh") as HTMLInputElement | null;
        if (box) { e.preventDefault(); box.focus(); box.select(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Gợn sóng khi bấm nút (mẫu: .fx-ripple trong css/motion.css), tắt khi giảm chuyển động
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (document.documentElement.dataset.motion === "reduced") return;
      const el = (e.target as Element | null)?.closest<HTMLElement>("[data-ripple]");
      if (!el || (el as HTMLButtonElement).disabled) return;
      const box = el.getBoundingClientRect();
      const size = Math.max(box.width, box.height) * 2;
      const dot = document.createElement("span");
      dot.className = "fx-ripple";
      dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - box.left - size / 2}px;top:${e.clientY - box.top - size / 2}px`;
      el.appendChild(dot);
      dot.addEventListener("animationend", () => dot.remove(), { once: true });
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  // Mục đang mở: liên kết khớp dài nhất (vd. /bang-gia/de-nghi thắng /bang-gia)
  const current = useMemo(() => {
    let best: { gi: number; item: NavItem } | null = null;
    groups.forEach((g, gi) => g.items.forEach((item) => {
      if (isActive(pathname, item.href) && (!best || item.href.length > best.item.href.length)) best = { gi, item };
    }));
    return best as { gi: number; item: NavItem } | null;
  }, [groups, pathname]);
  const [focusGroup, setFocusGroup] = useState<number>(current?.gi ?? 0);
  useEffect(() => { if (current) setFocusGroup(current.gi); }, [current]);

  // Menu con thu gọn: chỉ hiện khi bấm một nhóm trên dock, đóng khi chuyển trang / bấm ra ngoài / Esc
  const [flyout, setFlyout] = useState<number | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => setFlyout(null), [pathname]);
  useEffect(() => {
    if (flyout === null) return;
    const onDown = (e: PointerEvent) => { if (!asideRef.current?.contains(e.target as Node)) setFlyout(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFlyout(null); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [flyout]);


  const brand = (compact: boolean) => (
    <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-xl px-1 py-1 text-foreground" aria-label={compact ? "HANA Studio – trang chủ" : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon.svg" alt="" width={34} height={34} className="size-[34px] shrink-0 rounded-[10px] shadow-[var(--button-shadow)]" />
      {compact ? null : (
        <div className="min-w-0 leading-tight">
          <p className="text-[15px] font-semibold tracking-tight">HANA Studio</p>
          <p className="truncate text-xs text-muted-foreground" title={orgName}>{orgName}</p>
        </div>
      )}
    </Link>
  );

  const navList = (withRef: boolean, only?: number) => (
    <nav
      ref={withRef ? listRef : undefined}
      aria-label="Điều hướng chính"
      className="scrollbar-thin relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-2.5 py-4"
    >
      {groups.map((g, gi) => only !== undefined && gi !== only ? null : (
        <div key={groupKey(gi)} id={withRef ? groupKey(gi) : undefined} className="flex flex-col gap-1">
          {g.label ? (
            <p className={cn("px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider", gi === focusGroup ? "text-primary" : "text-muted-foreground")}>{g.label}</p>
          ) : null}
          {g.items.map((it) => {
            const Icon = ICONS[it.icon];
            const active = current?.item.href === it.href;
            return (
              <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined} className="sub-menu-link group">
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full border border-transparent",
                    active ? "[background:var(--recessed-background)] shadow-[var(--inset-shadow)]" : "[background:var(--raised-background)] shadow-[var(--button-shadow)]",
                  )}
                  aria-hidden
                >
                  <Icon className={cn("size-[15px]", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
                </span>
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.badge ? (
                  <span className="min-w-5 rounded-full px-1.5 py-0.5 text-center text-[11px] leading-none text-primary-foreground [background:var(--action-face)]" aria-label={`${it.badge} mục chưa đọc`}>
                    {it.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const allItems = groups.flatMap((g) => g.items);
  const notify = allItems.find((it) => it.href === "/thong-bao");
  const createLinks = CREATE_HREFS.map((h) => allItems.find((it) => it.href === h)).filter((it): it is NavItem => !!it);

  const roundBtn = "border border-transparent [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)] active:[background:var(--recessed-background)] active:shadow-[var(--inset-shadow)]";

  return (
    <div className="lg:flex lg:min-h-dvh lg:items-start lg:gap-5 lg:p-5">
      {/* Thanh trên cùng: điện thoại, máy tính bảng, cửa sổ hẹp */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-canvas/90 px-3 shadow-[0_6px_12px_-10px_var(--shade)] backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label="Mở menu"
          className={cn("grid size-10 place-items-center rounded-full", roundBtn)}
        >
          <Menu className="size-5" />
        </button>
        {brand(false)}
        <ThemeToggle className="ml-auto" />
      </header>

      {/* Ngăn kéo menu (điện thoại) */}
      <div className={cn("fixed inset-0 z-40 lg:hidden", open ? "pointer-events-auto" : "pointer-events-none")} aria-hidden={!open} inert={!open}>
        <div className={cn("absolute inset-0 bg-[var(--scrim)] transition-opacity", open ? "opacity-100" : "opacity-0")} onClick={() => setOpen(false)} />
        <div
          id="mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className={cn(
            "absolute inset-y-3 left-3 flex w-72 max-w-[85vw] flex-col gap-3 rounded-[1.75rem] border border-transparent p-3 [background:var(--raised-background)] shadow-[var(--overlay-shadow)] transition-transform duration-200",
            open ? "translate-x-0" : "-translate-x-[110%]",
          )}
        >
          <div className="flex items-center justify-between px-1">
            {brand(false)}
            <button type="button" onClick={() => setOpen(false)} aria-label="Đóng menu" className="grid size-9 place-items-center rounded-full hover:bg-hover">
              <X className="size-5" />
            </button>
          </div>
          <div className="sub-menu-well flex min-h-0 flex-1 flex-col">{open ? navList(false) : null}</div>
          <form action={logoutAction}>
            <button type="submit" className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-danger-ink hover:bg-hover">
              <LogOut className="size-4" aria-hidden /> Đăng xuất
            </button>
          </form>
        </div>
      </div>

      {/* Màn hình rộng: dock + menu con */}
      <aside ref={asideRef} className="sticky top-5 z-40 hidden h-[calc(100dvh-2.5rem)] shrink-0 lg:flex">
        <div className="dock-rail flex w-[4.25rem] flex-col items-center gap-2 py-3">
          {brand(true)}
          <div className="my-1 h-px w-8 bg-line" aria-hidden />
          <div className="scrollbar-thin flex min-h-0 flex-1 flex-col items-center gap-2.5 overflow-y-auto px-1 py-1" role="group" aria-label="Nhóm chức năng">
            {groups.map((g, gi) => {
              const Icon = ICONS[g.icon ?? g.items[0]?.icon ?? "home"];
              const here = gi === (current?.gi ?? -1);
              return (
                <button
                  key={groupKey(gi)}
                  type="button"
                  className="dock-button"
                  aria-current={here ? "true" : undefined}
                  aria-expanded={flyout === gi}
                  aria-controls="menu-con"
                  aria-label={`Nhóm ${groupName(g)}`}
                  title={groupName(g)}
                  onClick={() => { setFocusGroup(gi); setFlyout((f) => (f === gi ? null : gi)); }}
                >
                  <Icon className="size-5" aria-hidden />
                </button>
              );
            })}
          </div>
          <ThemeToggle />
        </div>
        {flyout !== null ? (
          <div id="menu-con" className="sub-menu-well fx-pop absolute left-[calc(100%+0.75rem)] top-0 flex max-h-full w-60 flex-col shadow-[var(--overlay-shadow)]">
            {groups[flyout] && !groups[flyout]!.label ? <p className="px-5 pt-4 text-[11px] font-semibold uppercase tracking-wider text-primary">Chung</p> : null}
            {navList(true, flyout)}
          </div>
        ) : null}
      </aside>

      {/* Glass panel: thanh trên + nội dung */}
      <div className="glass-panel min-h-[calc(100dvh-3.5rem)] min-w-0 flex-1 max-lg:rounded-none max-lg:border-0 max-lg:bg-transparent max-lg:shadow-none lg:min-h-[calc(100dvh-2.5rem)]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3 px-4 pt-4 sm:px-6 lg:px-8 lg:pt-6">
          {/* Tên trang đang mở */}
          <div className="min-w-0 flex-1" aria-hidden>
            <p className="truncate text-lg font-bold leading-tight tracking-tight sm:text-xl">{current?.item.label ?? orgName}</p>
            <p className="truncate text-xs text-muted-foreground">{current && groups[current.gi]!.label ? groups[current.gi]!.label : orgName}</p>
          </div>

          {searchable ? (
            <form action="/tim-kiem" method="get" role="search" className="relative order-last w-full sm:order-none sm:w-56 xl:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                id="tim-kiem-nhanh"
                name="q"
                type="search"
                placeholder="Tìm kiếm nhanh…"
                aria-label="Tìm kiếm nhanh"
                className="h-11 w-full rounded-full border border-transparent pl-10 pr-14 text-sm [background:var(--recessed-background)] shadow-[var(--inset-shadow)] placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              />
              <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md px-1.5 py-0.5 font-sans text-[10px] text-muted-foreground shadow-[var(--button-shadow)] sm:block" aria-hidden>Ctrl K</kbd>
            </form>
          ) : null}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">

            {createLinks.length ? (
              <TopMenu label="Tạo mới" icon={<Plus className="size-5" />} buttonClass={cn("hidden size-11 place-items-center rounded-full sm:grid", roundBtn)}>
                <p className="px-3 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Tạo mới</p>
                {createLinks.map((it) => {
                  const Icon = ICONS[it.icon];
                  return (
                    <Link key={it.href} href={`${it.href}?tao=1`} role="menuitem" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-hover">
                      <Icon className="size-4 text-muted-foreground" aria-hidden />
                      {it.label}
                    </Link>
                  );
                })}
              </TopMenu>
            ) : null}

            <TopMenu label="Mở nhanh" icon={<LayoutGrid className="size-5" />} buttonClass={cn("hidden size-11 place-items-center rounded-full sm:grid", roundBtn)} wide>
              <div className="grid grid-cols-3 gap-1.5">
                {groups.flatMap((g) => g.items).slice(0, 12).map((it) => {
                  const Icon = ICONS[it.icon];
                  return (
                    <Link key={it.href} href={it.href} role="menuitem" className="flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 text-center text-[11px] leading-tight hover:bg-hover">
                      <span className="grid size-10 place-items-center rounded-full [background:var(--raised-background)] shadow-[var(--button-shadow)]">
                        <Icon className="size-[18px]" aria-hidden />
                      </span>
                      <span className="line-clamp-2">{it.label}</span>
                    </Link>
                  );
                })}
              </div>
            </TopMenu>

            {notify ? (
              <Link
                href={notify.href}
                aria-label={notify.badge ? `Thông báo — ${notify.badge} chưa đọc` : "Thông báo"}
                title="Thông báo"
                className={cn("relative grid size-11 place-items-center rounded-full", roundBtn)}
              >
                <Bell className="size-5" aria-hidden />
                {notify.badge ? (
                  <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full px-1 text-[10px] [background:var(--action-face)] font-bold leading-5 text-primary-foreground shadow-[0_0_0_2px_var(--canvas)]" aria-hidden>
                    {notify.badge > 99 ? "99+" : notify.badge}
                  </span>
                ) : null}
              </Link>
            ) : null}

            <TopMenu
              label="Tài khoản của tôi"
              testId="sidebar-profile"
              icon={
                <span className="relative">
                  <Avatar name={userName} src={avatarSrc(userId, avatarVersion)} className="size-11 text-sm" />
                  <span className="absolute bottom-0 right-0 size-3 rounded-full bg-[var(--chart-green)] shadow-[0_0_0_2px_var(--canvas)]" aria-hidden />
                </span>
              }
              buttonClass="grid size-12 place-items-center rounded-full p-0.5 [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)]"
            >
              <div className="flex items-center gap-3 px-3 pb-2 pt-1">
                <Avatar name={userName} src={avatarSrc(userId, avatarVersion)} className="size-10 text-sm" />
                <span className="min-w-0 leading-tight">
                  <span className="block truncate text-sm font-semibold">{userName}</span>
                  <span className="block truncate text-xs text-muted-foreground">{roleLabel}</span>
                </span>
              </div>
              <div className="my-1 h-px bg-line" aria-hidden />
              <Link href="/cai-dat/ho-so" role="menuitem" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-hover">
                <UserRound className="size-4 text-muted-foreground" aria-hidden /> Hồ sơ của tôi
              </Link>
              <Link href="/cai-dat" role="menuitem" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm hover:bg-hover">
                <Settings className="size-4 text-muted-foreground" aria-hidden /> Cài đặt
              </Link>
              <form action={logoutAction}>
                <button type="submit" role="menuitem" aria-label="Đăng xuất" className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-danger-ink hover:bg-hover">
                  <LogOut className="size-4" aria-hidden /> Đăng xuất
                </button>
              </form>
            </TopMenu>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

// Trang hỗ trợ mở biểu mẫu tạo mới qua ?tao=1 (trang tự kiểm tra quyền)
const CREATE_HREFS = ["/video", "/du-an", "/tai-khoan", "/lien-he", "/co-hoi", "/san-pham", "/bang-gia"];

function TopMenu({ label, icon, buttonClass, testId, wide, children }: { label: string; icon: React.ReactNode; buttonClass: string; testId?: string; wide?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" data-testid={testId} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={buttonClass}>
        {icon}
      </button>
      {open ? (
        <div role="menu" aria-label={label} className={cn("fx-pop absolute right-0 top-[calc(100%+0.6rem)] z-50 rounded-2xl border border-transparent p-2 [background:var(--raised-background)] shadow-[var(--overlay-shadow)]", wide ? "w-72" : "w-60")}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
