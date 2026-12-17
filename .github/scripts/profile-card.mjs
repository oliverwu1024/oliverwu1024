// Renders a GitHub-style (dark) profile card: contribution calendar on top,
// language donut + activity radar + totals underneath.
// Usage: GITHUB_TOKEN=... USERNAME=... node profile-card.mjs <out.svg>
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const { GITHUB_TOKEN, USERNAME } = process.env;
const out = process.argv[2] ?? "profile-card/profile-card.svg";

const query = `query($login:String!){user(login:$login){
  contributionsCollection{
    startedAt endedAt
    totalCommitContributions totalIssueContributions totalPullRequestContributions
    totalPullRequestReviewContributions totalRepositoryContributions
    commitContributionsByRepository(maxRepositories:100){
      contributions{totalCount} repository{
        languages(first:20, orderBy:{field:SIZE, direction:DESC}){totalSize edges{size node{name}}}}}
    contributionCalendar{totalContributions
      weeks{contributionDays{date contributionCount contributionLevel weekday}}}}
  repositories(first:100, ownerAffiliations:OWNER, isFork:false){
    nodes{stargazerCount forkCount}}}}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `bearer ${GITHUB_TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query, variables: { login: USERNAME } }),
});
const json = await res.json();
if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
const user = json.data.user;
const cc = user.contributionsCollection;
const cal = cc.contributionCalendar;

// ---------- theme ----------
const C = {
  bg: "#0d1117", border: "#3d444d", text: "#f0f6fc", muted: "#9198a1", grid: "#3d444d",
  accent: "#e3b341",
  levels: { NONE: "#151b23", FIRST_QUARTILE: "#033a16", SECOND_QUARTILE: "#196c2e",
            THIRD_QUARTILE: "#2ea043", FOURTH_QUARTILE: "#56d364" },
};
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fmt = (n) => n.toLocaleString("en-US");

// ---------- calendar ----------
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const CELL = 11, GAP = 3, P = CELL + GAP;
const PAD = 20, LEFT = PAD + 32, TOP = 64;
const weeks = cal.weeks;
const W = LEFT + weeks.length * P - GAP + PAD;
const month = (d) => new Date(d + "T00:00:00Z").getUTCMonth();

let cells = "", months = "", lastMonth = -1;
weeks.forEach((w, i) => {
  const x = LEFT + i * P;
  const m = month(w.contributionDays[0].date);
  if (m !== lastMonth) {
    // a partial first week would put two labels on top of each other
    const crowded = i === 0 && weeks.length > 1 && month(weeks[1].contributionDays[0].date) !== m;
    if (!crowded) months += `<text x="${x}" y="${TOP - 8}">${MONTHS[m]}</text>`;
    lastMonth = m;
  }
  for (const d of w.contributionDays) {
    const n = d.contributionCount;
    cells += `<rect x="${x}" y="${TOP + d.weekday * P}" width="${CELL}" height="${CELL}" rx="2" fill="${C.levels[d.contributionLevel]}" stroke="#ffffff0d"><title>${n} contribution${n === 1 ? "" : "s"} on ${d.date}</title></rect>`;
  }
});
const dayLabels = [[1, "Mon"], [3, "Wed"], [5, "Fri"]]
  .map(([wd, t]) => `<text x="${PAD}" y="${TOP + wd * P + CELL - 1}">${t}</text>`).join("");
const legendY = TOP + 7 * P + 14;
const legendX = W - PAD - 30 - 5 * P;
const legend = Object.values(C.levels)
  .map((c, i) => `<rect x="${legendX + i * P}" y="${legendY}" width="${CELL}" height="${CELL}" rx="2" fill="${c}" stroke="#ffffff0d"/>`).join("");

// ---------- lower panels ----------
const LOWER = legendY + CELL + 24;          // divider line
const PANEL_H = 250;
const H = LOWER + PANEL_H;
const midY = LOWER + PANEL_H / 2 + 4;

// Languages: each repo's commits are split across its languages by code size, so
// secondary languages get credit instead of everything going to the primary one.
const langMap = new Map();
for (const r of cc.commitContributionsByRepository) {
  const { totalSize, edges } = r.repository.languages;
  if (!totalSize) continue;
  for (const { size, node } of edges) {
    const cur = langMap.get(node.name) ?? { name: node.name, n: 0 };
    cur.n += r.contributions.totalCount * (size / totalSize);
    langMap.set(node.name, cur);
  }
}
let langs = [...langMap.values()].sort((a, b) => b.n - a.n);
if (langs.length > 6) {
  const rest = langs.slice(5).reduce((s, l) => s + l.n, 0);
  langs = [...langs.slice(0, 5), { name: "Other", n: rest }];
}
// GitHub's own language colors are too alike here (TypeScript/Python are both blue,
// Kotlin/C# both purple), so use a fixed high-contrast color per language.
const LANG_COLORS = {
  TypeScript: "#338ced", Kotlin: "#e76624", "C#": "#00a888", Python: "#d28e05",
  Rust: "#e24d8b", JavaScript: "#0aac23", R: "#9887ef", CSS: "#eb6263", Other: "#6e7681",
};
const spare = Object.values(LANG_COLORS).filter((c) => !langs.some((l) => LANG_COLORS[l.name] === c));
for (const l of langs) l.color = LANG_COLORS[l.name] ?? spare.shift() ?? LANG_COLORS.Other;
const langTotal = langs.reduce((s, l) => s + l.n, 0) || 1;
const pct = (n) => { const v = (n / langTotal) * 100; return v > 0 && v < 1 ? "<1%" : `${Math.round(v)}%`; };

let donut = "";
{
  const cx = PAD + 78, cy = midY, r = 58, sw = 26, circ = 2 * Math.PI * r;
  let acc = 0;
  donut += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${langs.length ? C.bg : C.levels.NONE}" stroke-width="${sw}"/>`;
  for (const l of langs) {
    const len = (l.n / langTotal) * circ;
    donut += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${l.color}" stroke-width="${sw}" stroke-dasharray="${Math.max(len - 2, 0.5).toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"><title>${esc(l.name)}: ${((l.n / langTotal) * 100).toFixed(1)}%</title></circle>`;
    acc += len;
  }
  const lx = cx + r + sw / 2 + 24, rowH = 24;
  const ly = cy - ((langs.length - 1) * rowH) / 2;
  langs.forEach((l, i) => {
    const y = ly + i * rowH;
    donut += `<rect x="${lx}" y="${y - 6}" width="12" height="12" rx="3" fill="${l.color}"/>`;
    donut += `<text x="${lx + 20}" y="${y + 4}" fill="${C.text}" font-size="13">${esc(l.name)}</text>`;
    donut += `<text x="${lx + 128}" y="${y + 4}" fill="${C.muted}" font-size="12" text-anchor="end">${esc(pct(l.n))}</text>`;
  });
}

// activity radar, log scale 1 · 10 · 100 · 1K · 10K
let radar = "";
{
  const cx = W / 2 + 45, cy = midY + 6, R = 82;
  const axes = [
    ["Commit", cc.totalCommitContributions],
    ["Issue", cc.totalIssueContributions],
    ["PullReq", cc.totalPullRequestContributions],
    ["Review", cc.totalPullRequestReviewContributions],
    ["Repo", cc.totalRepositoryContributions],
  ];
  const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
  const pt = (i, rad) => [cx + rad * Math.cos(ang(i)), cy + rad * Math.sin(ang(i))];
  const scale = (v) => (v <= 0 ? 0 : Math.min(1, (Math.log10(v) + 1) / 5)) * R;
  for (let k = 1; k <= 5; k++) {
    const pts = axes.map((_, i) => pt(i, (k / 5) * R).map((n) => n.toFixed(1)).join(",")).join(" ");
    radar += `<polygon points="${pts}" fill="none" stroke="${C.grid}" stroke-dasharray="3 3"/>`;
    radar += `<text x="${cx + 3}" y="${cy - (k / 5) * R + 3}" fill="${C.muted}" font-size="8">${["1", "10", "100", "1K", "10K"][k - 1]}</text>`;
  }
  axes.forEach(([name, v], i) => {
    const [x, y] = pt(i, R);
    radar += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${C.grid}" stroke-dasharray="3 3"/>`;
    const [tx, ty] = pt(i, R + 20);
    radar += `<text x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" fill="${C.text}" font-size="12" text-anchor="middle">${name}<title>${fmt(v)} ${name}</title></text>`;
  });
  const shape = axes.map(([, v], i) => pt(i, scale(v)).map((n) => n.toFixed(1)).join(",")).join(" ");
  radar += `<polygon points="${shape}" fill="${C.accent}" fill-opacity="0.35" stroke="${C.accent}" stroke-width="2" stroke-linejoin="round"/>`;
}

// totals
let totals = "";
{
  const stars = user.repositories.nodes.reduce((s, r) => s + r.stargazerCount, 0);
  const forks = user.repositories.nodes.reduce((s, r) => s + r.forkCount, 0);
  const STAR = "M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Zm0 2.445L6.615 5.5a.75.75 0 0 1-.564.41l-3.097.45 2.24 2.184a.75.75 0 0 1 .216.664l-.528 3.084 2.769-1.456a.75.75 0 0 1 .698 0l2.77 1.456-.53-3.084a.75.75 0 0 1 .216-.664l2.24-2.183-3.096-.45a.75.75 0 0 1-.564-.41L8 2.694Z";
  const FORK = "M5 5.372v.878c0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75v-.878a2.25 2.25 0 1 1 1.5 0v.878a2.25 2.25 0 0 1-2.25 2.25h-1.5v2.128a2.251 2.251 0 1 1-1.5 0V8.5h-1.5A2.25 2.25 0 0 1 3.5 6.25v-.878a2.25 2.25 0 1 1 1.5 0ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Zm6.75.75a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm-3 8.75a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z";
  const x = W - PAD - 175;
  const rows = [
    [null, cal.totalContributions, "contributions", C.accent],
    [STAR, stars, stars === 1 ? "star" : "stars", C.text],
    [FORK, forks, forks === 1 ? "fork" : "forks", C.text],
  ];
  const top = midY - 52;
  rows.forEach(([icon, n, label, color], i) => {
    const y = top + i * 44;
    if (icon) totals += `<path d="${icon}" fill="${C.muted}" transform="translate(${x} ${y - 14}) scale(1.1)"/>`;
    else totals += `<rect x="${x + 1}" y="${y - 13}" width="15" height="15" rx="3" fill="${C.levels.FOURTH_QUARTILE}"/>`;
    totals += `<text x="${x + 26}" y="${y}" fill="${color}" font-size="22" font-weight="600">${fmt(n)}<tspan dx="8" fill="${C.muted}" font-size="13" font-weight="400">${label}</tspan></text>`;
  });
  const d = (s) => s.slice(0, 10);
  totals += `<text x="${x}" y="${top + 3 * 44 - 4}" fill="${C.muted}" font-size="11">${d(cc.startedAt)} → ${d(cc.endedAt)}</text>`;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="6" fill="${C.bg}" stroke="${C.border}"/>
<text x="${PAD}" y="32" fill="${C.text}" font-size="16">${fmt(cal.totalContributions)} contributions in the last year</text>
<g fill="${C.muted}" font-size="11">${months}${dayLabels}
<text x="${legendX - 8}" y="${legendY + CELL - 1}" text-anchor="end">Less</text>
<text x="${legendX + 5 * P + 4}" y="${legendY + CELL - 1}">More</text></g>
${cells}${legend}
<line x1="${PAD}" y1="${LOWER}" x2="${W - PAD}" y2="${LOWER}" stroke="${C.border}"/>
${donut}
${radar}
${totals}
</svg>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, svg);
console.log(`wrote ${out} (${cal.totalContributions} contributions, ${langs.length} languages)`);
