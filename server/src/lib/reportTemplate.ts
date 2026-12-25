// The report template: turns a day's report data into a picture (SVG). The PNG and the PDF
// are both made from this one drawing, so a change here shows up everywhere the report is
// sent. It follows the look of the report card in the app.

import { Insight } from './reportInsights';
import { ReportSnapshot } from './reportSnapshot';
import { runExtras, runPaceText } from './runKinds';

/** Width of the drawing; everything is laid out in these units and scaled up when rendered. */
export const REPORT_WIDTH = 400;

const P = {
  paper: '#F3F7FC',
  tile: '#FFFFFF',
  line: '#DCE5F0',
  track: '#E1E9F3',
  ink: '#12202B',
  muted: '#5F6E7C',
  faint: '#94A1AE',
  brand: '#1F7A54',
  brandDeep: '#0E4D34',
  brandLight: '#2A9466',
  brandSoft: '#E2F1EA',
  lime: '#C9F27B',
  amber: '#FFC773',
  warn: '#C2571F',
  warnSoft: '#FDF0E8',
  plan: '#2B6CB0',
  planSoft: '#E8F1FB',
  protein: '#D9643A',
  carbs: '#3B82C4',
  fat: '#D6A32B',
  water: '#2F9BD8',
  burn: '#E2703A',
};

const FONT = 'Inter';
const MEAL_NAMES: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
const num = (n: number) => Math.round(n).toLocaleString('en-IN');
const litres = (ml: number) => (Math.round(ml / 100) / 10).toFixed(1);
const MAX_BADGES = 3;
const MAX_RUNS = 2;
const share = (value: number, goal: number) => (goal > 0 ? Math.max(0, Math.min(1, value / goal)) : 0);

/** The date in words: "Saturday, 3 October". */
function longDate(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

// SVG text does not wrap by itself, so lines are broken here from an estimate of each
// character's width. It errs on the wide side so text never runs out of its box.
function charWidth(ch: string): number {
  if (" .,:;'!|il".includes(ch)) return 0.3;
  if ('fjrt()-/'.includes(ch)) return 0.4;
  if ('mwMW'.includes(ch)) return 0.9;
  if (ch >= 'A' && ch <= 'Z') return 0.7;
  if (ch >= '0' && ch <= '9') return 0.64;
  return 0.58;
}
const textWidth = (s: string, size: number) => [...s].reduce((w, ch) => w + charWidth(ch), 0) * size;

function wrap(s: string, size: number, maxWidth: number, maxLines = 4): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of s.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, size) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  return [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1]}…`];
}

/** Cuts a single line that is too long and ends it with "…". */
function fit(s: string, size: number, maxWidth: number): string {
  if (textWidth(s, size) <= maxWidth) return s;
  let out = s;
  while (out.length > 1 && textWidth(`${out}…`, size) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

interface TextStyle {
  size: number;
  weight?: 400 | 600 | 700;
  fill?: string;
  anchor?: 'start' | 'middle' | 'end';
  spacing?: number;
}

/** One line of text; `y` is its baseline. */
function text(x: number, y: number, s: string, { size, weight = 400, fill = P.ink, anchor = 'start', spacing }: TextStyle): string {
  const extra = spacing ? ` letter-spacing="${spacing}"` : '';
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${extra}>${esc(s)}</text>`;
}

const rect = (x: number, y: number, w: number, h: number, fill: string, r = 0, extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${extra}/>`;

const bar = (x: number, y: number, w: number, progress: number, color: string) =>
  rect(x, y, w, 6, P.track, 3) + (progress > 0 ? rect(x, y, Math.max(6, w * progress), 6, color, 3) : '');

/** Draws the report and says how tall it came out. */
export function renderReportSvg(report: ReportSnapshot): { svg: string; width: number; height: number } {
  const W = REPORT_WIDTH;
  const { totals, targets, insights, exercise, water } = report;
  const out: string[] = [];
  const eaten = totals.caloriesKcal;
  const goal = targets?.caloriesKcal ?? 0;
  const left = report.remaining?.caloriesKcal ?? null;
  const over = left != null && left < 0;

  // ---- The green top: whose day, the calorie ring and the verdict
  const verdictLines = wrap(insights.headline, 13, W - 40 - 24 - (insights.goalsTotal > 0 ? 70 : 0), 3);
  const verdictH = Math.max(44, 20 + verdictLines.length * 18);
  const activities = report.activities ?? [];
  // A badge for each thing the user did, under the date.
  const badgesH = activities.length > 0 ? 38 : 0;
  const heroH = 20 + 28 + 12 + 32 + 22 + badgesH + 18 + 124 + 18 + verdictH + 22;

  out.push(
    `<defs><linearGradient id="green" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${P.brandDeep}"/><stop offset="1" stop-color="${P.brandLight}"/></linearGradient></defs>`,
    rect(0, 0, W, heroH, 'url(#green)'),
    `<circle cx="${W - 16}" cy="14" r="110" fill="#FFFFFF" opacity="0.06"/>`,
    `<circle cx="27" cy="38" r="5" fill="${P.lime}"/>`,
    text(38, 39, 'GetFit 360', { size: 13, weight: 600, fill: '#FFFFFF' }),
  );
  if (report.streak > 1) {
    const label = `${report.streak}-day streak`;
    const w = textWidth(label, 13) + 22;
    out.push(rect(W - 20 - w, 20, w, 28, '#FFFFFF', 14, ' opacity="0.16"'), text(W - 20 - w / 2, 39, label, { size: 13, weight: 600, fill: '#FFFFFF', anchor: 'middle' }));
  }
  const title = report.firstName ? `${report.firstName}'s day` : 'My day';
  out.push(
    text(20, 86, fit(title, 26, W - 40), { size: 26, weight: 700, fill: '#FFFFFF', spacing: -0.4 }),
    text(20, 108, longDate(report.date), { size: 14, fill: '#FFFFFF' }).replace('<text', '<text opacity="0.78"'),
  );

  if (activities.length > 0) {
    const labels = activities.slice(0, MAX_BADGES).map(a => a.label);
    if (activities.length > MAX_BADGES) labels.push(`+${activities.length - MAX_BADGES} more`);
    let bx = 20;
    for (const label of labels) {
      const shown = fit(label, 12, 120);
      const w = textWidth(shown, 12) + 34;
      if (bx + w > W - 20) break;
      out.push(
        rect(bx, 122, w, 26, P.lime, 13),
        `<circle cx="${bx + 14}" cy="135" r="4" fill="${P.brandDeep}"/>`,
        text(bx + 24, 139.5, shown, { size: 12, weight: 700, fill: P.brandDeep }),
      );
      bx += w + 6;
    }
  }

  const ringY = 132 + badgesH;
  const cx = 20 + 62;
  const cy = ringY + 62;
  const r = 56;
  const around = 2 * Math.PI * r;
  const progress = share(eaten, goal);
  out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="12"/>`);
  if (progress > 0) {
    out.push(
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${over ? P.amber : P.lime}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${around} ${around}" stroke-dashoffset="${around * (1 - progress)}" transform="rotate(-90 ${cx} ${cy})"/>`,
    );
  }
  out.push(
    text(cx, cy + 6, num(eaten), { size: 28, weight: 700, fill: '#FFFFFF', anchor: 'middle', spacing: -0.6 }),
    text(cx, cy + 24, 'kcal eaten', { size: 12, fill: '#FFFFFF', anchor: 'middle' }).replace('<text', '<text opacity="0.78"'),
  );

  const stats: { value: string; label: string; color: string }[] = [];
  if (goal > 0) stats.push({ value: num(goal), label: 'kcal goal', color: '#FFFFFF' });
  else stats.push({ value: String(report.meals.length), label: report.meals.length === 1 ? 'meal logged' : 'meals logged', color: '#FFFFFF' });
  if (exercise.burnedKcal > 0) stats.push({ value: num(exercise.burnedKcal), label: 'kcal burned', color: '#FFFFFF' });
  if (left != null) stats.push({ value: num(Math.abs(left)), label: over ? 'kcal over' : 'kcal left', color: over ? P.amber : P.lime });
  const statX = 20 + 124 + 22;
  let statY = cy - (stats.length * 42 - 6) / 2;
  for (const s of stats) {
    out.push(
      text(statX, statY + 18, s.value, { size: 19, weight: 600, fill: s.color }),
      text(statX, statY + 33, s.label, { size: 12, fill: '#FFFFFF' }).replace('<text', '<text opacity="0.78"'),
    );
    statY += 42;
  }

  const verdictY = ringY + 124 + 18;
  out.push(rect(20, verdictY, W - 40, verdictH, '#FFFFFF', 16, ' opacity="0.16"'));
  const firstLine = verdictY + (verdictH - verdictLines.length * 18) / 2 + 13;
  verdictLines.forEach((line, i) => out.push(text(32, firstLine + i * 18, line, { size: 13, weight: 600, fill: '#FFFFFF' })));
  if (insights.goalsTotal > 0) {
    const bx = W - 20 - 12 - 50;
    const by = verdictY + (verdictH - 34) / 2;
    out.push(
      rect(bx, by, 50, 34, P.lime, 12),
      text(bx + 25, by + 16, `${insights.goalsHit}/${insights.goalsTotal}`, { size: 13, weight: 700, fill: P.brandDeep, anchor: 'middle' }),
      text(bx + 25, by + 28, 'goals', { size: 10, weight: 600, fill: P.brandDeep, anchor: 'middle' }),
    );
  }

  // ---- The body: each block is drawn at `y` and moves it down
  const X = 14;
  const BW = W - 28;
  let y = heroH + 14;

  const list = (heading: string, items: Insight[], color: string, soft: string) => {
    if (items.length === 0) return;
    const rows = items.map(item => wrap(item.text, 14, BW - 28 - 36, 3));
    const h = 14 + 18 + rows.reduce((sum, lines) => sum + 9 + Math.max(26, lines.length * 19), 0) + 14;
    out.push(rect(X, y, BW, h, soft, 16), text(X + 14, y + 27, heading.toUpperCase(), { size: 12, weight: 700, fill: color, spacing: 1 }));
    let rowY = y + 14 + 18;
    for (const lines of rows) {
      const rowH = Math.max(26, lines.length * 19);
      rowY += 9;
      out.push(`<circle cx="${X + 27}" cy="${rowY + rowH / 2}" r="13" fill="${P.tile}"/>`, `<circle cx="${X + 27}" cy="${rowY + rowH / 2}" r="4.5" fill="${color}"/>`);
      const top = rowY + (rowH - lines.length * 19) / 2 + 14;
      lines.forEach((line, i) => out.push(text(X + 50, top + i * 19, line, { size: 14 })));
      rowY += rowH;
    }
    y += h + 12;
  };
  list('What went well', insights.good, P.brand, P.brandSoft);
  list('What to work on', insights.bad, P.warn, P.warnSoft);
  list(insights.status === 'in_progress' ? 'Still to do today' : 'Plan for tomorrow', insights.tips, P.plan, P.planSoft);

  const tile = (h: number) => rect(X, y, BW, h, P.tile, 16, ` stroke="${P.line}" stroke-width="1"`);

  const macros = [
    { label: 'Protein', value: totals.proteinG, goal: targets?.proteinG ?? 0, color: P.protein },
    { label: 'Carbs', value: totals.carbsG, goal: targets?.carbsG ?? 0, color: P.carbs },
    { label: 'Fat', value: totals.fatG, goal: targets?.fatG ?? 0, color: P.fat },
  ];
  const macroSum = totals.proteinG + totals.carbsG + totals.fatG;
  if (macroSum > 0) {
    out.push(tile(84));
    const colW = (BW - 28 - 28) / 3;
    macros.forEach((m, i) => {
      const mx = X + 14 + i * (colW + 14);
      const value = num(m.value);
      out.push(
        `<circle cx="${mx + 4}" cy="${y + 22}" r="4" fill="${m.color}"/>`,
        text(mx + 14, y + 26, m.label, { size: 12, fill: P.muted }),
        text(mx, y + 50, value, { size: 16, weight: 600 }),
        text(mx + textWidth(value, 16) + 2, y + 50, m.goal > 0 ? `/ ${num(m.goal)} g` : 'g', { size: 12, fill: P.faint }),
        bar(mx, y + 62, colW, m.goal > 0 ? share(m.value, m.goal) : share(m.value, macroSum), m.color),
      );
    });
    y += 84 + 12;
  }

  // Fibre, counted against its daily goal, on a line of its own under the macros.
  const fibreGoal = targets?.fiberG ?? 0;
  if (macroSum > 0 || totals.fiberG > 0) {
    const h = fibreGoal > 0 ? 62 : 46;
    out.push(tile(h), `<circle cx="${X + 20}" cy="${y + 24}" r="5" fill="${P.brand}"/>`, text(X + 32, y + 28, 'Fibre', { size: 13, weight: 600 }));
    const eatenText = `${num(totals.fiberG)} g`;
    const goalText = fibreGoal > 0 ? ` of ${num(fibreGoal)} g` : '';
    out.push(
      text(W - X - 14 - textWidth(goalText, 13), y + 29, eatenText, { size: 18, weight: 700, fill: P.brand, anchor: 'end' }),
      text(W - X - 14, y + 29, goalText.trim(), { size: 13, fill: P.muted, anchor: 'end' }),
    );
    if (fibreGoal > 0) out.push(bar(X + 14, y + 42, BW - 28, share(totals.fiberG, fibreGoal), P.brand));
    y += h + 12;
  }

  // Water gets a line of its own, so how much was drunk is plain to see, even when it was none.
  if (water.goalMl > 0 || water.totalMl > 0) {
    out.push(tile(76), `<circle cx="${X + 20}" cy="${y + 24}" r="5" fill="${P.water}"/>`, text(X + 32, y + 28, 'Water', { size: 13, weight: 600 }));
    const drunk = `${litres(water.totalMl)} L`;
    const goalText = water.goalMl > 0 ? ` of ${litres(water.goalMl)} L` : '';
    out.push(
      text(W - X - 14 - textWidth(goalText, 13), y + 29, drunk, { size: 18, weight: 700, fill: P.water, anchor: 'end' }),
      text(W - X - 14, y + 29, goalText.trim(), { size: 13, fill: P.muted, anchor: 'end' }),
    );
    if (water.goalMl > 0) {
      const gap = water.goalMl - water.totalMl;
      const note = gap <= 0 ? 'Goal reached' : `${Math.round(share(water.totalMl, water.goalMl) * 100)}% of the goal, ${litres(gap)} L to go`;
      out.push(bar(X + 14, y + 42, BW - 28, share(water.totalMl, water.goalMl), P.water), text(X + 14, y + 64, note, { size: 12, fill: P.muted }));
    } else {
      out.push(text(X + 14, y + 56, 'No water goal set', { size: 12, fill: P.muted }));
    }
    y += 76 + 12;
  }

  const tiles: { value: string; label: string; color: string }[] = [];
  if (exercise.steps > 0) tiles.push({ value: num(exercise.steps), label: 'steps', color: P.brand });
  if (exercise.minutes > 0) tiles.push({ value: `${num(exercise.minutes)} min`, label: 'active', color: P.burn });
  if (tiles.length > 0) {
    const gap = 10;
    const tw = (BW - gap * (tiles.length - 1)) / tiles.length;
    tiles.forEach((t, i) => {
      const tx = X + i * (tw + gap);
      out.push(
        rect(tx, y, tw, 58, P.tile, 16, ` stroke="${P.line}" stroke-width="1"`),
        `<circle cx="${tx + 16}" cy="${y + 21}" r="5" fill="${t.color}"/>`,
        text(tx + 28, y + 26, t.value, { size: 16, weight: 600 }),
        text(tx + 12, y + 44, fit(t.label, 12, tw - 24), { size: 12, fill: P.muted }),
      );
    });
    y += 58 + 12;
  }

  // Runs and walks tracked with the app, each with the shape of its path
  const tracked = (report.runs ?? []).slice(0, MAX_RUNS);
  for (const run of tracked) {
    const box = 84;
    out.push(tile(box + 24), rect(X + 12, y + 12, box, box, P.brandSoft, 12));
    const pad = 10;
    const scale = (box - pad * 2) / 100;
    const at = ([px, py]: [number, number]) => `${(X + 12 + pad + px * scale).toFixed(1)} ${(y + 12 + pad + py * scale).toFixed(1)}`;
    for (const line of run.path) {
      out.push(`<path d="M${line.map(at).join(' L')}" fill="none" stroke="${P.brand}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    const first = run.path[0]?.[0];
    const lastLine = run.path[run.path.length - 1];
    const last = lastLine?.[lastLine.length - 1];
    // The start is a green dot, the finish a flag, so the two ends cannot be mistaken for each other.
    if (first) {
      const [sx, sy] = at(first).split(' ');
      out.push(`<circle cx="${sx}" cy="${sy}" r="5" fill="${P.brand}" stroke="${P.tile}" stroke-width="2"/>`);
    }
    if (last) {
      const [fx, fy] = at(last).split(' ').map(Number);
      out.push(
        `<circle cx="${fx}" cy="${fy}" r="2.5" fill="${P.ink}"/>`,
        `<path d="M${fx} ${fy} V${fy - 14}" stroke="${P.ink}" stroke-width="1.8" stroke-linecap="round"/>`,
        `<path d="M${fx} ${fy - 14} L${fx + 9} ${fy - 10.5} L${fx} ${fy - 7} Z" fill="${P.burn}"/>`,
      );
    }
    const tx = X + 12 + box + 14;
    const minutes = Math.max(1, Math.round(run.durationS / 60));
    const pace = runPaceText(run.kind, run.distanceM, run.durationS);
    out.push(
      text(tx, y + 27, `${run.kind.toUpperCase()} TRACKED`, { size: 11, weight: 700, fill: P.brand, spacing: 1 }),
      text(tx, y + 48, fit(run.title, 15, W - X - 14 - tx), { size: 15, weight: 600 }),
      text(tx, y + 70, `${(run.distanceM / 1000).toFixed(2)} km`, { size: 18, weight: 700 }),
      text(tx, y + 87, [`${num(minutes)} min`, pace, `${num(run.caloriesKcal)} kcal`].filter(Boolean).join(' · '), { size: 12, fill: P.muted }),
      // Steps and the climb, when the phone measured them; for runs and rides, the top speed and the highest point too.
      text(tx, y + 103, fit(runExtras(run).join(' · '), 12, W - X - 14 - tx), {
        size: 12,
        fill: P.muted,
      }),
    );
    y += box + 24 + 12;
  }

  // Food, meal by meal
  out.push(text(X + 4, y + 12, 'FOOD', { size: 12, weight: 700, fill: P.muted, spacing: 1 }));
  if (report.meals.length > 0) {
    const note = `${report.meals.length} ${report.meals.length === 1 ? 'meal' : 'meals'} · ${num(eaten)} kcal`;
    out.push(text(W - X - 4, y + 12, note, { size: 12, fill: P.muted, anchor: 'end' }));
  }
  y += 22;
  if (report.meals.length === 0) {
    out.push(tile(56), text(W / 2, y + 33, 'Nothing was logged on this day.', { size: 14, fill: P.muted, anchor: 'middle' }));
    y += 56 + 12;
  } else {
    // Every food that was logged is listed, so a meal's row is as tall as its list is long.
    const FOOD_LINE = 16;
    const rows = report.meals.map(meal => {
      const lines = wrap(meal.foods.join(', '), 12, BW - 28, Infinity);
      return { meal, lines, height: 38 + Math.max(1, lines.length) * FOOD_LINE };
    });
    const total = rows.reduce((sum, row) => sum + row.height, 0);
    out.push(tile(total));
    let ry = y;
    rows.forEach(({ meal, lines, height }, i) => {
      if (i > 0) out.push(rect(X + 14, ry, BW - 28, 1, P.line));
      out.push(
        text(X + 14, ry + 23, MEAL_NAMES[meal.mealType] ?? meal.mealType, { size: 13, weight: 600 }),
        text(W - X - 14, ry + 23, `${num(meal.caloriesKcal)} kcal`, { size: 13, weight: 600, anchor: 'end' }),
      );
      const top = ry;
      lines.forEach((line, n) => out.push(text(X + 14, top + 41 + n * FOOD_LINE, line, { size: 12, fill: P.muted })));
      ry += height;
    });
    y += total + 12;
  }

  // The closing line
  const cheer = wrap(insights.motivation, 16, BW - 32 - 30, 4);
  const cheerH = 32 + cheer.length * 22;
  out.push(rect(X, y, BW, cheerH, 'url(#green)', 16));
  const hx = X + 16;
  const hy = y + cheerH / 2 - 9;
  out.push(
    `<path transform="translate(${hx} ${hy}) scale(0.75)" fill="${P.lime}" d="M12 21s-7.500-4.600-10-9.300C0.300 8.300 2 4.500 5.600 4.500c2.300 0 3.900 1.200 4.900 2.800l1.500 0c1-1.600 2.600-2.800 4.900-2.800C20.500 4.500 22.200 8.300 20.500 11.700 18 16.400 12 21 12 21z"/>`,
  );
  cheer.forEach((line, i) => out.push(text(X + 46, y + 16 + 16 + i * 22, line, { size: 16, weight: 600, fill: '#FFFFFF' })));
  y += cheerH + 14;

  out.push(text(W / 2, y + 10, 'Tracked with GetFit 360', { size: 12, fill: P.muted, anchor: 'middle' }));
  const height = Math.ceil(y + 26);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">${rect(0, 0, W, height, P.paper)}${out.join('')}</svg>`;
  return { svg, width: W, height };
}
