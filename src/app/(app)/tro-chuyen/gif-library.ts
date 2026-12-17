export type GifCategory = "tat-ca" | "cam-xuc" | "cong-viec" | "chuc-mung";

export interface BuiltinGif {
  id: string;
  file: string;
  title: string;
  category: Exclude<GifCategory, "tat-ca">;
  keywords: string;
}

export const GIF_CATEGORIES: { id: GifCategory; label: string }[] = [
  { id: "tat-ca", label: "Tất cả" },
  { id: "cam-xuc", label: "Cảm xúc" },
  { id: "cong-viec", label: "Công việc" },
  { id: "chuc-mung", label: "Chúc mừng" },
];

export const BUILTIN_GIFS: BuiltinGif[] = [
  {
    id: "vo-tay",
    file: "vo-tay.gif",
    title: "Vỗ tay",
    category: "chuc-mung",
    keywords: "vo tay clap hoan ho tuyet voi",
  },
  {
    id: "tha-tim",
    file: "tha-tim.gif",
    title: "Thả tim",
    category: "cam-xuc",
    keywords: "tha tim yeu thich love heart",
  },
  {
    id: "cuoi-haha",
    file: "cuoi-haha.gif",
    title: "Cười haha",
    category: "cam-xuc",
    keywords: "cuoi haha lol vui qua hai",
  },
  {
    id: "ok-duyet",
    file: "ok-duyet.gif",
    title: "OK duyệt",
    category: "cong-viec",
    keywords: "ok duyet dong y done approve",
  },
  {
    id: "chay-qua",
    file: "chay-qua.gif",
    title: "Cháy quá",
    category: "cam-xuc",
    keywords: "chay qua fire hot dinh cao",
  },
  {
    id: "ten-lua",
    file: "ten-lua.gif",
    title: "Tăng tốc",
    category: "cong-viec",
    keywords: "ten lua tang toc rocket nhanh",
  },
  {
    id: "ca-phe",
    file: "ca-phe.gif",
    title: "Cà phê nào",
    category: "cong-viec",
    keywords: "ca phe coffee nghi ngoi sang tao",
  },
  {
    id: "quay-phim",
    file: "quay-phim.gif",
    title: "Quay dựng",
    category: "cong-viec",
    keywords: "quay phim dung video studio rec",
  },
  {
    id: "100-diem",
    file: "100-diem.gif",
    title: "100 điểm",
    category: "chuc-mung",
    keywords: "100 diem xuat sac hoan hao",
  },
  {
    id: "chuc-mung",
    file: "chuc-mung.gif",
    title: "Chúc mừng",
    category: "chuc-mung",
    keywords: "chuc mung cup chien thang congrats",
  },
  {
    id: "suy-nghi",
    file: "suy-nghi.gif",
    title: "Đang nghĩ",
    category: "cong-viec",
    keywords: "suy nghi y tuong idea think",
  },
  {
    id: "xin-chao",
    file: "xin-chao.gif",
    title: "Xin chào",
    category: "cam-xuc",
    keywords: "xin chao hello hi chao buoi sang",
  },
  {
    id: "khoc-rong",
    file: "khoc-rong.gif",
    title: "Hu hu",
    category: "cam-xuc",
    keywords: "khoc buon hu hu cry",
  },
  {
    id: "deadline",
    file: "deadline.gif",
    title: "Deadline!",
    category: "cong-viec",
    keywords: "deadline gap dong ho tre han",
  },
  {
    id: "cam-on",
    file: "cam-on.gif",
    title: "Cảm ơn",
    category: "cam-xuc",
    keywords: "cam on thank you tri an",
  },
  {
    id: "tuyet-voi",
    file: "tuyet-voi.gif",
    title: "Tuyệt vời",
    category: "chuc-mung",
    keywords: "tuyet voi ngoi sao star xuat sac",
  },
];

export function filterBuiltinGifs(query: string, category: GifCategory): BuiltinGif[] {
  const q = query.trim().toLowerCase();
  return BUILTIN_GIFS.filter((gif) => {
    if (category !== "tat-ca" && gif.category !== category) return false;
    if (!q) return true;
    const haystack = `${gif.title} ${gif.keywords}`.toLowerCase();
    return haystack.includes(q);
  });
}
