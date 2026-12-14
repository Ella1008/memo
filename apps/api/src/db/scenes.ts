/** 種子資料用的示意插圖。全部由程式畫出，不是真實歷史照片。 */
interface Tone { sky: string; far: string; wall: string[]; trim: string; roof: string; road: string; ink: string; leaf: string; accent: string; light: string }
const THEN: Tone = { sky: "#e3d3b4", far: "#cdb892", wall: ["#b89c74", "#a88b63", "#c2a87f"], trim: "#e9dcc0", roof: "#5f4c38", road: "#bfa67e", ink: "#4a3a2a", leaf: "#7d6f4d", accent: "#8a6a48", light: "#f1e6cd" };
const NOW: Tone = { sky: "#bfe0ee", far: "#9cc7c4", wall: ["#d9785f", "#e9b95c", "#7fa8a0"], trim: "#fff5e1", roof: "#4f5d66", road: "#8b9299", ink: "#2f3b40", leaf: "#4d9a5b", accent: "#c8452f", light: "#fffaf0" };

const svg = (t: Tone, body: string, caption: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice"><rect width="1200" height="800" fill="${t.sky}"/>${body}` +
  `<g><rect x="24" y="744" width="${caption.length * 24 + 28}" height="38" rx="8" fill="#fff" opacity=".88"/><text x="38" y="771" font-family="sans-serif" font-size="22" fill="#333">${caption}</text></g></svg>`;
const rect = (x: number, y: number, w: number, h: number, f: string, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" ${extra}/>`;
const tree = (t: Tone, x: number, y: number, r: number) => rect(x - r * 0.12, y, r * 0.24, r * 1.5, t.roof) + `<circle cx="${x}" cy="${y - r * 0.3}" r="${r}" fill="${t.leaf}"/><circle cx="${x - r * 0.7}" cy="${y}" r="${r * 0.7}" fill="${t.leaf}"/><circle cx="${x + r * 0.7}" cy="${y}" r="${r * 0.7}" fill="${t.leaf}"/>`;

function street(t: Tone, modern: boolean) {
  const house = (x: number, w: number, i: number) => {
    const wall = t.wall[i % 3]!;
    const top = 190 + (i % 2) * 24;
    const win = [0, 1, 2].map((k) => rect(x + 30 + k * ((w - 60) / 3) + 8, top + 100, (w - 60) / 3 - 16, 110, t.ink, 'rx="4" opacity=".75"') + rect(x + 30 + k * ((w - 60) / 3) + 8, top + 150, (w - 60) / 3 - 16, 6, t.trim)).join("");
    const gable = `<path d="M${x} ${top + 40}h${w}v-34h-${w * 0.22}q-${w * 0.06} -64 -${w * 0.28} -64t-${w * 0.28} 64h-${w * 0.22}z" fill="${wall}"/><circle cx="${x + w / 2}" cy="${top - 14}" r="18" fill="${t.trim}"/>`;
    const arcade = rect(x + 22, 470, w - 44, 170, t.ink, 'opacity=".82"') + rect(x, 450, 26, 190, wall) + rect(x + w - 26, 450, 26, 190, wall) + `<path d="M${x + 22} 500q${(w - 44) / 2} -60 ${w - 44} 0v-32h-${w - 44}z" fill="${wall}"/>`;
    const shop = modern ? rect(x + 60, 530, w - 120, 110, t.light, 'opacity=".9"') : rect(x + 70, 560, w - 140, 80, t.accent) + rect(x + 70, 540, w - 140, 14, t.trim);
    const sign = modern ? rect(x + w - 62, top + 90, 44, 170, i % 2 ? "#2d7f78" : t.accent, 'rx="6"') : rect(x + w / 2 - 70, 424, 140, 36, t.roof, 'rx="3"');
    return gable + rect(x, top + 36, w, 420, wall) + rect(x, top + 60, w, 10, t.trim) + win + rect(x, 440, w, 12, t.trim) + arcade + shop + sign;
  };
  const bike = `<g stroke="${t.ink}" stroke-width="7" fill="none"><circle cx="300" cy="700" r="38"/><circle cx="410" cy="700" r="38"/><path d="M300 700l36 -58h52l22 58m-22 -58l-34 58h-54m36 -58l-10 -22h-18m70 22l-4 -26h20"/></g>`;
  const scooter = `<g><circle cx="300" cy="706" r="26" fill="${t.ink}"/><circle cx="420" cy="706" r="26" fill="${t.ink}"/><path d="M290 690q0 -40 60 -36h60l20 36v12h-130z" fill="${t.accent}"/><path d="M410 660l14 -56h22" stroke="${t.ink}" stroke-width="8" fill="none"/></g>`;
  return rect(0, 340, 1200, 320, t.far) + [0, 1, 2, 3].map((i) => house(20 + i * 292, 284, i)).join("") + rect(0, 640, 1200, 160, t.road) +
    (modern ? rect(0, 712, 1200, 8, "#fff", 'opacity=".8"') + tree(t, 905, 560, 46) : "") + (modern ? scooter : bike);
}
function school(t: Tone, modern: boolean) {
  const flag = rect(930, 170, 8, 450, t.trim) + `<path d="M938 178h86v54h-86z" fill="${t.accent}"/>`;
  const old = `<path d="M120 400l80 -110h560l80 110z" fill="${t.roof}"/>` + rect(150, 400, 660, 220, t.wall[2]!) +
    [0, 1, 2, 3, 4].map((i) => (i === 2 ? rect(430, 460, 100, 160, t.ink, 'opacity=".8"') : rect(180 + i * 126, 450, 92, 96, t.ink, 'opacity=".7"') + rect(180 + i * 126, 495, 92, 5, t.trim) + rect(224 + i * 126, 450, 5, 96, t.trim))).join("");
  const now = rect(120, 180, 720, 440, t.trim) + [0, 1, 2].map((f) => rect(120, 180 + f * 146, 720, 20, t.wall[f]!) + [0, 1, 2, 3, 4].map((i) => rect(150 + i * 138, 222 + f * 146, 108, 78, "#8fc3d4", 'rx="4"')).join("")).join("") + rect(430, 520, 100, 100, t.ink, 'opacity=".8"');
  return `<ellipse cx="300" cy="640" rx="700" ry="160" fill="${t.far}"/>` + (modern ? now : old) + flag + rect(0, 620, 1200, 180, t.road) + `<ellipse cx="560" cy="720" rx="420" ry="46" fill="none" stroke="${t.trim}" stroke-width="7"/>` + tree(t, 1070, 470, 110);
}
function station(t: Tone, modern: boolean) {
  const building = `<path d="M260 330l100 -110h480l100 110z" fill="${t.roof}"/>` + rect(290, 330, 620, 250, t.wall[1]!) + `<path d="M500 330l100 -120l100 120z" fill="${t.trim}"/><circle cx="600" cy="286" r="28" fill="${t.light}" stroke="${t.ink}" stroke-width="6"/><path d="M600 286v-16m0 16l12 6" stroke="${t.ink}" stroke-width="5"/>` +
    [0, 1, 3, 4].map((i) => rect(320 + i * 118, 390, 80, 110, t.ink, 'opacity=".7" rx="4"')).join("") + rect(548, 400, 104, 180, t.ink, 'opacity=".82"');
  const steam = rect(120, 590, 250, 90, t.ink) + rect(330, 540, 90, 140, t.ink) + rect(150, 530, 34, 60, t.ink) + [180, 250, 320, 390].map((x) => `<circle cx="${x}" cy="690" r="28" fill="${t.roof}" stroke="${t.trim}" stroke-width="5"/>`).join("") +
    `<g fill="${t.light}" opacity=".85"><circle cx="170" cy="480" r="34"/><circle cx="210" cy="430" r="46"/><circle cx="270" cy="380" r="56"/></g>` + [0, 1].map((i) => rect(440 + i * 260, 560, 240, 120, t.accent) + [0, 1, 2].map((k) => rect(462 + i * 260 + k * 72, 584, 52, 46, t.light)).join("")).join("");
  const emu = `<path d="M70 690v-90q10 -50 80 -50h900v140z" fill="#f4f4ef"/>` + rect(70, 640, 980, 18, "#e2752f") + `<path d="M96 620q10 -46 60 -46h40v46z" fill="${t.ink}"/>` + [0, 1, 2, 3, 4, 5].map((i) => rect(236 + i * 134, 576, 92, 46, "#59788a", 'rx="8"')).join("");
  return rect(0, 420, 1200, 200, t.far) + tree(t, 130, 400, 70) + tree(t, 1080, 400, 80) + building + rect(0, 580, 1200, 220, t.road) + rect(0, 706, 1200, 10, t.ink) + (modern ? emu : steam);
}
const grocery = (t: Tone) => {
  const jars = [0, 1, 2, 3, 4, 5].map((i) => `<rect x="${210 + i * 134}" y="330" width="96" height="120" rx="18" fill="${t.light}" opacity=".8"/><rect x="${222 + i * 134}" y="${370 + (i % 3) * 12}" width="72" height="${72 - (i % 3) * 12}" rx="10" fill="${t.wall[i % 3]}"/>${rect(218 + i * 134, 316, 80, 18, t.accent)}`).join("");
  return rect(0, 0, 1200, 800, t.wall[1]!) + rect(160, 150, 880, 14, t.roof) + rect(160, 450, 880, 18, t.roof) + jars + [0, 1, 2, 3].map((i) => rect(200 + i * 220, 60 + (i % 2) * 8, 150, 88, t.wall[(i + 1) % 3]!) + rect(214 + i * 220, 84 + (i % 2) * 8, 122, 34, t.light)).join("") + rect(90, 560, 1020, 240, t.roof) + rect(90, 550, 1020, 26, t.trim) + `<circle cx="600" cy="230" r="46" fill="${t.light}"/>` + rect(596, 160, 8, 40, t.ink);
};
const sewing = (t: Tone) =>
  rect(0, 0, 1200, 800, t.sky) + rect(700, 80, 360, 300, t.light) + rect(874, 80, 12, 300, t.trim) + rect(700, 224, 360, 12, t.trim) + rect(140, 540, 920, 34, t.roof) + rect(210, 574, 22, 226, t.ink) + rect(960, 574, 22, 226, t.ink) +
  `<path d="M300 540v-40h560v-190q0 -50 -60 -50h-330q-90 0 -100 70v60h60v-40q4 -30 50 -30h190q40 0 40 40v120h-410z" fill="${t.ink}"/><circle cx="880" cy="340" r="62" fill="none" stroke="${t.accent}" stroke-width="18"/>` + rect(392, 390, 10, 110, t.trim) + `<path d="M180 540q120 -60 260 -12t300 4v8z" fill="${t.wall[0]}"/>`;
const table = (t: Tone) => {
  const person = (x: number, y: number, s: number, c: string) => `<circle cx="${x}" cy="${y}" r="${46 * s}" fill="${t.light}"/><path d="M${x - 46 * s} ${y - 6}a${46 * s} ${46 * s} 0 0 1 ${92 * s} 0z" fill="${t.ink}"/><path d="M${x - 80 * s} ${y + 190 * s}q0 -${140 * s} ${80 * s} -${140 * s}t${80 * s} ${140 * s}z" fill="${c}"/>`;
  return rect(0, 0, 1200, 800, t.far) + rect(420, 60, 360, 130, t.light) + rect(440, 78, 320, 94, t.wall[2]!) + person(330, 330, 1, t.wall[0]!) + person(510, 300, 1.06, t.accent) + person(690, 300, 1.06, t.wall[1]!) + person(870, 330, 1, t.roof) + person(600, 380, 0.7, t.trim) +
    `<ellipse cx="600" cy="640" rx="480" ry="130" fill="${t.roof}"/><ellipse cx="600" cy="624" rx="480" ry="126" fill="${t.accent}"/>` + [[380, 600], [520, 660], [600, 580], [690, 664], [820, 604]].map(([x, y], i) => `<ellipse cx="${x}" cy="${y}" rx="72" ry="26" fill="${t.light}"/><ellipse cx="${x}" cy="${y! - 6}" rx="48" ry="15" fill="${t.wall[i % 3]}"/>`).join("");
};
const lanterns = (t: Tone) =>
  rect(0, 0, 1200, 800, t.roof) + rect(0, 560, 1200, 240, t.ink) + `<path d="M60 560v-170l90 -60q450 -70 900 0l90 60v170z" fill="${t.wall[0]}"/><path d="M20 400q120 -20 150 -90q430 -70 860 0q30 70 150 90q-60 10 -130 -14q-450 -70 -900 0q-70 24 -130 14z" fill="${t.accent}"/>` + [0, 1, 2, 3, 4].map((i) => rect(170 + i * 200, 400, 26, 160, t.accent)).join("") +
  [0, 1, 2, 3, 4, 5].map((i) => `<path d="M${130 + i * 188} 0v${90 + (i % 2) * 50}" stroke="${t.trim}" stroke-width="4"/><ellipse cx="${130 + i * 188}" cy="${140 + (i % 2) * 50}" rx="54" ry="48" fill="${t.accent}"/><ellipse cx="${130 + i * 188}" cy="${140 + (i % 2) * 50}" rx="24" ry="48" fill="none" stroke="${t.light}" stroke-width="4" opacity=".7"/>${rect(112 + i * 188, 92 + (i % 2) * 50, 36, 10, t.trim)}`).join("");

const cap = "示意插圖，不是真實照片";
export const SCENES = {
  streetThen: () => svg(THEN, street(THEN, false), cap),
  streetNow: () => svg(NOW, street(NOW, true), cap),
  schoolThen: () => svg(THEN, school(THEN, false), cap),
  schoolNow: () => svg(NOW, school(NOW, true), cap),
  stationThen: () => svg(THEN, station(THEN, false), cap),
  stationNow: () => svg(NOW, station(NOW, true), cap),
  grocery: () => svg(THEN, grocery(THEN), cap),
  sewing: () => svg(THEN, sewing(THEN), cap),
  table: () => svg(THEN, table(THEN), cap),
  lanterns: () => svg({ ...THEN, accent: "#a8482f" }, lanterns({ ...THEN, accent: "#a8482f" }), cap),
} as const;
