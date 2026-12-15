"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard, Clapperboard, FileText, Bell, MessagesSquare, Users, Settings, Menu, X, LogOut, UserPlus, Building2, Contact, Target,
  FileSignature, ScrollText, ShoppingCart, Package, Tags, Ruler, BookOpen, FolderKanban, Handshake, Wallet, CheckSquare, Network,
  BadgeCheck, CalendarCheck, Banknote, Briefcase, Layers, Megaphone, Factory, BarChart3, Search, Home, UserRound, ChevronDown,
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

const EASE = "cubic-bezier(.2,.8,.2,1)";

/** Hiệu ứng vào trang (bản mẫu: GlassMotion.mount): trang trôi lên, khối đầu trang nổi lần lượt, dòng bảng trượt vào. */
function usePageMotion(host: React.RefObject<HTMLElement | null>, pathname: string) {
  useEffect(() => {
    const el = host.current;
    if (!el || typeof el.animate !== "function" || document.hidden) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced") return;
    const anims: Animation[] = [];
    const play = (t: Element, frames: Keyframe[], opt: KeyframeAnimationOptions) => { anims.push(t.animate(frames, { fill: "backwards", easing: EASE, ...opt })); };

    play(el, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 240 });

    // Khối cấp đầu của trang: đi xuống qua các lớp bọc chỉ có một con
    let node: Element | null = el.querySelector("#noi-dung") ?? el;
    const flow = (parent: Element) => [...parent.children].filter((c) => {
      const cs = getComputedStyle(c);
      return (c as HTMLElement).offsetHeight > 0 && cs.position !== "fixed" && cs.position !== "absolute";
    });
    for (let depth = 0; depth < 4 && node; depth++) {
      const kids = flow(node);
      if (kids.length === 1) node = kids[0]!; else break;
    }
    if (node) {
      flow(node).slice(0, 8).forEach((c, i) => {
        play(c, [{ opacity: 0, transform: "translateY(13px) scale(.985)" }, { opacity: 1, transform: "translateY(0) scale(1)" }], { duration: 350, delay: 40 + i * 34 });
      });
    }
    [...el.querySelectorAll("tbody > tr")].slice(0, 8).forEach((r, i) => {
      play(r, [{ opacity: 0, transform: "translateX(6px)" }, { opacity: 1, transform: "translateX(0)" }], { duration: 240, delay: 90 + i * 22 });
    });
    return () => anims.forEach((a) => a.cancel());
  }, [host, pathname]);
}

const groupKey = (i: number) => `nhom-${i}`;
const groupName = (g: NavGroup) => g.label ?? "Tổng quan";
const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

/**
 * Khung ứng dụng Soft UI (theo mẫu DL_SoftUI_Dashboard):
 * dock icon theo nhóm (khe tròn trượt theo nhóm đang chọn) · tấm kính có khe tiêu đề và khe tìm kiếm ·
 * menu con lõm liệt kê các mục của nhóm · nội dung cuộn bên trong khung. Điện thoại: thanh trên + ngăn kéo.
 */
export function AppNav({ groups, orgName, userName, userId, avatarVersion, roleLabel, logoutAction, searchable = false, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  usePageMotion(contentRef, pathname);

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

  // Mặt nổi trượt tới mục đang mở (chỉ ở menu con trên máy tính)
  const [pill, setPill] = useState<{ y: number; h: number; x: number; w: number } | null>(null);
  const activeGroupIdx = groups[focusGroup] ? focusGroup : 0;
  useLayoutEffect(() => {
    const nav = listRef.current;
    if (!nav) return;
    const measure = () => {
      const link = nav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!link || !link.offsetHeight) { setPill(null); return; }
      const next = { y: link.offsetTop, h: link.offsetHeight, x: link.offsetLeft, w: link.offsetWidth };
      setPill((old) => (old && old.y === next.y && old.h === next.h && old.x === next.x && old.w === next.w ? old : next));
    };
    measure();
    // Đo lại khi khung đổi cỡ (đổi kích thước cửa sổ, tải xong phông chữ) để mặt nổi luôn khít mục đang chọn
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    nav.querySelectorAll("a").forEach((a) => ro.observe(a));
    document.fonts?.ready.then(measure).catch(() => undefined);
    return () => ro.disconnect();
  }, [pathname, activeGroupIdx, groups]);

  const navList = (withRef: boolean, only?: number) => (
    <nav
      ref={withRef ? listRef : undefined}
      aria-label="Điều hướng chính"
      className="scrollbar-thin relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-2.5 py-4"
    >
      {withRef ? (
        <span aria-hidden className="submenu-pill" style={pill ? { transform: `translate(${pill.x}px, ${pill.y}px)`, height: pill.h, width: pill.w } : { opacity: 0, height: 0, width: 0 }} />
      ) : null}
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
  const roundBtn = "border border-transparent [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)] active:[background:var(--recessed-background)] active:shadow-[var(--inset-shadow)]";
  const activeGroup = groups[focusGroup] ? focusGroup : 0;
  const TitleIcon = ICONS[(current ? groups[current.gi]?.icon ?? current.item.icon : groups[activeGroup]?.icon) ?? "home"];

  return (
    <>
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

      {/* Khung ứng dụng theo mẫu: dock có khe trượt theo nhóm + tấm kính có khe tiêu đề / tìm kiếm */}
      <div className="hana-shell">
        <ShellDock
          groups={groups}
          active={activeGroup}
          here={current?.gi ?? -1}
          onPick={(gi) => {
            setFocusGroup(gi);
            const first = groups[gi]?.items[0];
            if (first && current?.gi !== gi) router.push(first.href);
          }}
        />
        <ShellPanel active={activeGroup} groupCount={groups.length} pathname={pathname} searchable={searchable}>
          <h1 className="hana-title" aria-hidden>
            <TitleIcon className="size-[18px] shrink-0 text-primary" />
            <span className="truncate">{current?.item.label ?? orgName}</span>
          </h1>

          <div className="hana-topbar">
            {searchable ? (
              <form action="/tim-kiem" method="get" role="search" className="hana-search">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input
                  id="tim-kiem-nhanh"
                  name="q"
                  type="search"
                  placeholder="Tìm kiếm"
                  aria-label="Tìm kiếm nhanh"
                  className="h-11 w-full rounded-full border border-transparent pl-10 pr-14 text-sm [background:var(--recessed-background)] shadow-[var(--well-shadow)] placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                />
                <kbd className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-md px-1.5 py-0.5 font-sans text-[10px] text-muted-foreground shadow-[var(--button-shadow)] sm:block" aria-hidden>Ctrl K</kbd>
              </form>
            ) : null}

            <div className="hana-account flex shrink-0 items-center gap-2.5">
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
                  <>
                    <span className="relative">
                      <Avatar name={userName} src={avatarSrc(userId, avatarVersion)} className="size-10 text-sm" />
                      <span className="absolute bottom-0 right-0 size-2.5 rounded-full bg-[var(--chart-green)] shadow-[0_0_0_2px_var(--surface)]" aria-hidden />
                    </span>
                    <span className="hidden min-w-0 max-w-36 text-left leading-tight sm:block">
                      <span className="block text-xs text-muted-foreground">Xin chào</span>
                      <span className="block truncate text-[15px] font-semibold tracking-tight">{userName}</span>
                    </span>
                    <ChevronDown className="hidden size-3.5 text-muted-foreground sm:block" aria-hidden />
                  </>
                }
                buttonClass="flex items-center gap-2.5 rounded-full p-1 pr-1 sm:pr-3 [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)]"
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

          {/* Menu con lõm: các mục của nhóm đang chọn */}
          <div className="hana-submenu sub-menu-well">{navList(true, activeGroup)}</div>

          <div ref={contentRef} className="hana-content" data-shell-content>{children}</div>
        </ShellPanel>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Hình học khung (chuyển từ js/script.js của mẫu Daymark Supply)        */
/* ------------------------------------------------------------------ */

const STEP = 52; // độ sâu bậc tiêu đề
const INSET = 1.5;
const SEARCH_FLOOR = 62;
const DOCK_W = 134;
const NAV_TOP = 113;
const NAV_GAP = 112;
const navCenter = (i: number) => NAV_TOP + i * NAV_GAP + 23;
const dockHeight = (n: number) => Math.max(4, n) * NAV_GAP + 172;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ease = (t: number) => 1 - (1 - t) ** 3;
const reducedMotion = () =>
  typeof window !== "undefined" && (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced");

/** Đường viền dock có khe tròn ôm vòng chỉ báo tại `center` (toạ độ dock gốc 134 × H). */
function dockContour(center: number, h: number) {
  const edge = 94, notch = 52, circleX = 88, fillet = 32, filletX = edge - fillet;
  const distance = notch + fillet;
  const shoulder = Math.sqrt(distance ** 2 - (filletX - circleX) ** 2);
  const tx = circleX + ((filletX - circleX) * notch) / distance;
  const ty = (shoulder * notch) / distance;
  const cap = h - 50.5;
  return `M48.5 5 A45.5 45.5 0 0 1 94 50.5 V${center - shoulder} A${fillet} ${fillet} 0 0 1 ${tx} ${center - ty}
    A${notch} ${notch} 0 0 0 ${tx} ${center + ty} A${fillet} ${fillet} 0 0 1 ${edge} ${center + shoulder}
    V${cap} A45.5 45.5 0 0 1 3 ${cap} V50.5 A45.5 45.5 0 0 1 48.5 5 Z`;
}

function useAnimatedCenter(target: number) {
  const [pos, setPos] = useState(target);
  const posRef = useRef(target);
  useEffect(() => {
    const from = posRef.current;
    if (Math.abs(from - target) < 0.01 || reducedMotion()) { posRef.current = target; setPos(target); return; }
    const dur = Math.min(360, 240 + Math.abs(target - from) * 0.25);
    let start = 0, raf = 0;
    const step = (now: number) => {
      if (!start) start = now;
      const t = clamp((now - start) / dur, 0, 1);
      posRef.current = from + (target - from) * ease(t);
      setPos(posRef.current);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return pos;
}

// Vị trí khe dock dùng chung cho tấm kính (để mép trái phình theo)
const dockBus = { center: navCenter(0), hoverY: navCenter(0), hover: 0, listeners: new Set<() => void>() };
const smooth = (lo: number, hi: number, v: number) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
const bendPath = (x: number, y: number, above: number, below: number, depth: number) => {
  const tip = x - depth;
  return `V${y - above} C${x} ${y - above * 0.58} ${tip} ${y - above * 0.5} ${tip} ${y} C${tip} ${y + below * 0.5} ${x} ${y + below * 0.58} ${x} ${y + below}`;
};

// Thứ tự vẽ: khúc phình phía trên trước (đường đi từ trên xuống dưới)
function hoverAbove(_p: string, _s: string, cy: number, bus: typeof dockBus, geo: { dockTop: number; scale: number }) {
  return geo.dockTop + bus.hoverY * geo.scale < cy;
}

function ShellDock({ groups, active, here, onPick }: { groups: NavGroup[]; active: number; here: number; onPick: (gi: number) => void }) {
  const h = dockHeight(groups.length);
  const center = useAnimatedCenter(navCenter(active));
  useEffect(() => { dockBus.center = center; dockBus.listeners.forEach((f) => f()); }, [center]);

  // Rê chuột qua biểu tượng: mép khung phình nhẹ theo (mẫu: hoverStrength / hoverY)
  const hoverTarget = useRef<{ y: number; on: number }>({ y: navCenter(active), on: 0 });
  const raf = useRef(0);
  const run = () => {
    if (raf.current || reducedMotion()) return;
    let last = 0;
    const step = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
      last = now;
      const t = hoverTarget.current;
      dockBus.hover += (t.on - dockBus.hover) * (1 - Math.exp(-dt * 20));
      if (t.on) dockBus.hoverY += (t.y - dockBus.hoverY) * (1 - Math.exp(-dt * 24));
      dockBus.listeners.forEach((f) => f());
      if (Math.abs(dockBus.hover - t.on) < 0.003 && (!t.on || Math.abs(dockBus.hoverY - t.y) < 0.2)) { dockBus.hover = t.on; raf.current = 0; dockBus.listeners.forEach((f) => f()); return; }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  useEffect(() => () => { cancelAnimationFrame(raf.current); dockBus.hover = 0; }, []);
  return (
    <div className="hana-dock-position" style={{ height: h }}>
      <nav className="hana-dock" aria-label="Nhóm chức năng" style={{ height: h }} data-hana-dock>
        <svg className="hana-dock-outline" viewBox={`0 0 ${DOCK_W} ${h}`} style={{ height: h }} fill="none" aria-hidden>
          <defs>
            <linearGradient id="hana-dock-edge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" /><stop offset="1" /></linearGradient>
            <linearGradient id="hana-dock-face" x1="0" y1="0" x2="1" y2="1"><stop offset="0" /><stop offset="1" /></linearGradient>
          </defs>
          <path d={dockContour(center, h)} fill="url(#hana-dock-face)" stroke="url(#hana-dock-edge)" strokeWidth="2.8" />
        </svg>
        <span className="hana-indicator" aria-hidden style={{ transform: `translate3d(0, ${center - 36}px, 0)` }} />
        {groups.map((g, gi) => {
          const Icon = ICONS[g.icon ?? g.items[0]?.icon ?? "home"];
          return (
            <button
              key={groupKey(gi)}
              type="button"
              className="hana-nav-button"
              style={{ top: NAV_TOP + gi * NAV_GAP }}
              aria-current={gi === here ? "true" : undefined}
              aria-pressed={gi === active}
              aria-label={`Nhóm ${groupName(g)}`}
              title={groupName(g)}
              onClick={() => onPick(gi)}
              onPointerEnter={() => { if (!hoverTarget.current.on) dockBus.hoverY = navCenter(gi); hoverTarget.current = { y: navCenter(gi), on: 1 }; run(); }}
              onPointerLeave={() => { hoverTarget.current = { ...hoverTarget.current, on: 0 }; run(); }}
            >
              <Icon className="size-7" aria-hidden />
            </button>
          );
        })}
        <ThemeToggle className="hana-dock-theme" />
      </nav>
    </div>
  );
}

function ShellPanel({ active, groupCount, pathname, searchable, children }: { active: number; groupCount: number; pathname: string; searchable: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const fillRef = useRef<SVGPathElement>(null);
  const gradRef = useRef<SVGLinearGradientElement>(null);

  // Về đầu trang khi chuyển trang (nội dung cuộn bên trong khung)
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[data-shell-content]")?.scrollTo({ top: 0 }); }, [pathname]);

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    let geo: { w: number; h: number; r: number; end: number; sh: number; dockTop: number; scale: number; depth: number; search: { l: number; r: number; s: number } | null } | null = null;

    const draw = () => {
      if (!geo) return;
      const { w, h, r, end, sh, search } = geo;
      const x2 = end + INSET * 0.4, right = w - INSET, bottom = h - INSET, floor = STEP + INSET;
      const rr = Math.max(8, r - INSET);
      // Mép trái phình về phía khe dock
      const span = Math.min(64, Math.max(30, 36 * geo.scale * 2.25), Math.max(12, (h - rr * 2 - STEP) / 2 - 6));
      const top = rr + floor, end2 = bottom - rr;
      const cy = clamp(geo.dockTop + dockBus.center * geo.scale, top + span + 4, end2 - span - 4);
      const selected = geo.depth > 0.2 ? bendPath(INSET, cy, span, span, geo.depth) : "";
      let preview = "";
      if (dockBus.hover > 0.003 && geo.depth > 0.2) {
        const hs = span * 0.85;
        const hy = clamp(geo.dockTop + dockBus.hoverY * geo.scale, top + span + 4, end2 - span - 4);
        const upper = hy < cy;
        const above = Math.min(hs, hy - (upper ? top : cy + span));
        const below = Math.min(hs, (upper ? cy - span : end2) - hy);
        const pd = geo.depth * 0.38 * dockBus.hover * smooth(0, hs / 2, Math.min(above, below));
        if (pd >= 0.005) preview = bendPath(INSET, hy, above, below, pd);
      }
      const bend = preview ? (hoverAbove(preview, selected, cy, dockBus, geo) ? preview + selected : selected + preview) : selected;
      const cut = search
        ? `H${search.r + 2 * search.s} C${search.r + search.s} ${INSET} ${search.r + search.s} ${SEARCH_FLOOR + INSET} ${search.r} ${SEARCH_FLOOR + INSET}
           H${search.l} C${search.l - search.s} ${SEARCH_FLOOR + INSET} ${search.l - search.s} ${INSET} ${search.l - 2 * search.s} ${INSET}`
        : "";
      const d = `M${INSET} ${top} ${bend} V${end2} Q${INSET} ${bottom} ${INSET + rr} ${bottom} H${right - rr} Q${right} ${bottom} ${right} ${bottom - rr}
        V${INSET + rr} Q${right} ${INSET} ${right - rr} ${INSET} ${cut} H${x2}
        C${x2 - sh} ${INSET} ${x2 - sh} ${floor} ${x2 - 2 * sh} ${floor} H${INSET + rr} Q${INSET} ${floor} ${INSET} ${top} Z`;
      pathRef.current?.setAttribute("d", d);
      fillRef.current?.setAttribute("d", d);
    };

    const measure = () => {
      if (!window.matchMedia("(min-width: 1024px)").matches) { geo = null; pathRef.current?.removeAttribute("d"); fillRef.current?.removeAttribute("d"); return; }
      const pr = panel.getBoundingClientRect();
      const sub = panel.querySelector<HTMLElement>(".hana-submenu");
      const acc = panel.querySelector<HTMLElement>(".hana-account");
      const dock = document.querySelector<HTMLElement>("[data-hana-dock]");
      const search = panel.querySelector<HTMLElement>(".hana-search");
      if (!sub) return;
      const w = panel.clientWidth, h = panel.clientHeight;
      const r = parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 32;
      const sr = sub.getBoundingClientRect();
      const sh = Math.min(28, Math.max(12, sub.clientWidth * 0.14));
      const end = Math.min(sr.right - pr.left + sh, w - r - 12);
      const accLeft = acc ? acc.getBoundingClientRect().left - pr.left : w - 200;
      const dr = dock?.getBoundingClientRect();
      const scale = dock && dock.offsetWidth ? (dr!.width / dock.offsetWidth) : 0.66;
      panel.style.setProperty("--content-left", `${sr.right - pr.left + 28}px`);
      panel.style.setProperty("--title-left", `${sr.left - pr.left + 25}px`);
      panel.style.setProperty("--title-width", `${Math.max(44, end - sh * 2 - 8 - (sr.left - pr.left + 25))}px`);
      let cut: { l: number; r: number; s: number } | null = null;
      if (search) {
        const room = Math.max(100, accLeft - end - 24);
        const centerX = end + room / 2;
        const width = Math.min(Math.min(380, Math.max(100, room - 44)), 300);
        panel.style.setProperty("--search-center", `${centerX}px`);
        panel.style.setProperty("--search-width", `${width}px`);
        if (room > 300) {
          const l = centerX - width / 2 - 10, rt = centerX + width / 2 + 10;
          const s = clamp(Math.min(l - end, accLeft - 12 - rt) / 2, 0, 24);
          cut = { l, r: rt, s };
        }
      }
      geo = {
        w, h, r, end, sh, scale, search: cut,
        dockTop: dr ? dr.top - pr.top : 0,
        depth: dr ? clamp(pr.left - (dr.left + 124 * scale) - 3, 0, 18) : 0,
      };
      gradRef.current?.setAttribute("gradientTransform", `scale(${w} ${h})`);
      draw();
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(panel);
    window.addEventListener("resize", measure);
    dockBus.listeners.add(draw);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); dockBus.listeners.delete(draw); };
  }, [active, groupCount, searchable]);

  return (
    <div ref={ref} className="hana-panel">
      <svg className="hana-panel-outline" aria-hidden fill="none">
        <defs>
          <linearGradient ref={gradRef} id="hana-panel-edge" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" /><stop offset=".52" /><stop offset="1" />
          </linearGradient>
        </defs>
        <path ref={fillRef} className="hana-panel-fill" />
        <path ref={pathRef} stroke="url(#hana-panel-edge)" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {children}
    </div>
  );
}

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
