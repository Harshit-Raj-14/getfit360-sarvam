// The daily report as an email. It follows the look of the report card: the green top with
// the day's calories, the three coloured lists, the numbers, the food and the closing line.
// Email programs understand far less than a browser, so this is tables and inline styles
// only: no SVG, no flexbox, nothing that Gmail or Outlook would drop.

import { Insight } from './reportInsights';
import { ReportSnapshot } from './reportSnapshot';
import { runPaceText } from './runKinds';

const P = {
  page: '#EEF3F9',
  paper: '#F3F7FC',
  tile: '#FFFFFF',
  line: '#DCE5F0',
  track: '#E1E9F3',
  ink: '#12202B',
  muted: '#5F6E7C',
  brand: '#1F7A54',
  brandDeep: '#0E4D34',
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
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MAX_FOODS = 3;
const MEAL_NAMES: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
const num = (n: number) => Math.round(n).toLocaleString('en-IN');
const litres = (ml: number) => (Math.round(ml / 100) / 10).toFixed(1);
const percent = (value: number, goal: number) => (goal > 0 ? Math.round(Math.max(0, Math.min(1, value / goal)) * 100) : 0);

function longDate(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** A progress bar: two table cells, the filled one and the rest. */
function bar(pct: number, color: string): string {
  const filled = Math.max(0, Math.min(100, pct));
  const cells =
    (filled > 0 ? `<td width="${filled}%" height="6" style="background:${color};border-radius:3px;font-size:0;line-height:0;">&nbsp;</td>` : '') +
    (filled < 100 ? `<td height="6" style="font-size:0;line-height:0;">&nbsp;</td>` : '');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${P.track};border-radius:3px;"><tr>${cells}</tr></table>`;
}

/** One of the three coloured lists. */
function list(title: string, items: Insight[], color: string, soft: string): string {
  if (items.length === 0) return '';
  const rows = items
    .map(
      item =>
        `<tr><td width="18" valign="top" style="padding:5px 0;color:${color};font-size:14px;line-height:20px;">&#9679;</td><td style="padding:5px 0;font-size:14px;line-height:20px;color:${P.ink};">${esc(item.text)}</td></tr>`,
    )
    .join('');
  return `<tr><td style="padding:0 14px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${soft};border-radius:16px;"><tr><td style="padding:14px 16px;">
      <div style="font-size:12px;font-weight:bold;letter-spacing:1px;color:${color};padding-bottom:4px;">${esc(title.toUpperCase())}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
    </td></tr></table>
  </td></tr>`;
}

const tile = (inner: string) =>
  `<tr><td style="padding:0 14px 12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${P.tile};border:1px solid ${P.line};border-radius:16px;"><tr><td style="padding:14px 16px;">${inner}</td></tr></table></td></tr>`;

/** The way to stop this email, step by step as the app shows it. */
const TURN_OFF =
  'To stop this email: in the GetFit 360 app, tap your profile picture (top right) → Meal, water and medicine reminders → End-of-day report, turn off "Send by email", then tap Save.';

export function renderReportEmail(report: ReportSnapshot): { subject: string; html: string; text: string } {
  const { totals, targets, insights, water, exercise } = report;
  const eaten = totals.caloriesKcal;
  const goal = targets?.caloriesKcal ?? 0;
  const left = report.remaining?.caloriesKcal ?? null;
  const over = left != null && left < 0;
  const activities = report.activities ?? [];
  const runs = report.runs ?? [];
  const planTitle = insights.status === 'in_progress' ? 'Still to do today' : 'Plan for tomorrow';

  // ---- The green top
  const stat = (value: string, label: string, color = '#FFFFFF') =>
    `<td align="center" style="padding:0 6px;"><div style="font-size:20px;font-weight:bold;color:${color};line-height:24px;">${value}</div><div style="font-size:12px;color:#CFE6DA;line-height:16px;">${label}</div></td>`;
  const stats = [
    stat(num(eaten), 'kcal eaten'),
    goal > 0 ? stat(num(goal), 'kcal goal') : '',
    exercise.burnedKcal > 0 ? stat(num(exercise.burnedKcal), 'kcal burned') : '',
    left != null ? stat(num(Math.abs(left)), over ? 'kcal over' : 'kcal left', over ? P.amber : P.lime) : '',
  ].join('');
  const badges = activities
    .slice(0, 4)
    .map(
      a =>
        `<span style="display:inline-block;background:${P.lime};color:${P.brandDeep};font-size:12px;font-weight:bold;border-radius:13px;padding:5px 11px;margin:0 6px 6px 0;">${esc(a.label)}</span>`,
    )
    .join('');
  const score =
    insights.goalsTotal > 0
      ? `<td width="64" align="right" valign="middle"><span style="display:inline-block;background:${P.lime};color:${P.brandDeep};border-radius:12px;padding:6px 10px;font-size:13px;font-weight:bold;text-align:center;line-height:15px;">${insights.goalsHit}/${insights.goalsTotal}<br><span style="font-size:10px;">goals</span></span></td>`
      : '';

  const hero = `<tr><td bgcolor="${P.brand}" style="background:${P.brandDeep};background:linear-gradient(135deg,${P.brandDeep},#2A9466);border-radius:24px 24px 0 0;padding:22px 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-size:13px;font-weight:bold;color:#FFFFFF;"><span style="color:${P.lime};">&#9679;</span> GetFit 360</td>
      ${report.streak > 1 ? `<td align="right"><span style="display:inline-block;background:#3E8468;color:#FFFFFF;font-size:13px;font-weight:bold;border-radius:14px;padding:5px 11px;">${report.streak}-day streak</span></td>` : ''}
    </tr></table>
    <div style="font-size:26px;font-weight:bold;color:#FFFFFF;line-height:32px;padding-top:14px;">${esc(report.firstName ? `${report.firstName}'s day` : 'Your day')}</div>
    <div style="font-size:14px;color:#CFE6DA;line-height:20px;">${esc(longDate(report.date))}</div>
    ${badges ? `<div style="padding-top:12px;">${badges}</div>` : ''}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;"><tr>${stats}</tr></table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;background:#3E8468;border-radius:16px;"><tr>
      <td style="padding:12px 14px;font-size:14px;font-weight:bold;color:#FFFFFF;line-height:20px;">${esc(insights.headline)}</td>${score ? score.replace('<td ', '<td style="padding-right:12px;" ') : ''}
    </tr></table>
  </td></tr>`;

  // ---- The numbers
  const macros = [
    { label: 'Protein', value: totals.proteinG, goal: targets?.proteinG ?? 0, color: P.protein },
    { label: 'Carbs', value: totals.carbsG, goal: targets?.carbsG ?? 0, color: P.carbs },
    { label: 'Fat', value: totals.fatG, goal: targets?.fatG ?? 0, color: P.fat },
  ];
  const macroSum = totals.proteinG + totals.carbsG + totals.fatG;
  const macroTile =
    macroSum > 0
      ? tile(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${macros
            .map(
              (m, i) =>
                `<td width="33%" valign="top" style="padding-${i === 0 ? 'right' : i === 2 ? 'left' : 'left:6px;padding-right'}:6px;">
              <div style="font-size:12px;color:${P.muted};"><span style="color:${m.color};">&#9679;</span> ${m.label}</div>
              <div style="font-size:16px;font-weight:bold;color:${P.ink};padding:4px 0 6px;">${num(m.value)}<span style="font-size:12px;font-weight:normal;color:${P.muted};"> ${m.goal > 0 ? `/ ${num(m.goal)} g` : 'g'}</span></div>
              ${bar(m.goal > 0 ? percent(m.value, m.goal) : percent(m.value, macroSum), m.color)}
            </td>`,
            )
            .join('')}</tr></table>`,
        )
      : '';

  const gap = water.goalMl - water.totalMl;
  const waterTile =
    water.goalMl > 0 || water.totalMl > 0
      ? tile(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="font-size:14px;font-weight:bold;color:${P.ink};"><span style="color:${P.water};">&#9679;</span> Water</td>
            <td align="right" style="font-size:13px;color:${P.muted};"><span style="font-size:18px;font-weight:bold;color:${P.water};">${litres(water.totalMl)} L</span>${water.goalMl > 0 ? ` of ${litres(water.goalMl)} L` : ''}</td>
          </tr></table>
          ${water.goalMl > 0 ? `<div style="padding:8px 0 6px;">${bar(percent(water.totalMl, water.goalMl), P.water)}</div><div style="font-size:12px;color:${P.muted};">${gap <= 0 ? 'Goal reached' : `${percent(water.totalMl, water.goalMl)}% of the goal, ${litres(gap)} L to go`}</div>` : ''}`,
        )
      : '';

  const moved = [
    exercise.steps > 0 ? `<b style="color:${P.ink};font-size:16px;">${num(exercise.steps)}</b> steps` : '',
    exercise.minutes > 0 ? `<b style="color:${P.ink};font-size:16px;">${num(exercise.minutes)} min</b> active` : '',
    ...runs.map(
      r =>
        `<b style="color:${P.ink};font-size:16px;">${(r.distanceM / 1000).toFixed(2)} km</b> ${r.kind} (${[`${num(Math.max(1, Math.round(r.durationS / 60)))} min`, runPaceText(r.kind, r.distanceM, r.durationS)].filter(Boolean).join(', ')})`,
    ),
  ].filter(Boolean);
  const movedTile = moved.length
    ? tile(moved.map(line => `<div style="font-size:13px;color:${P.muted};line-height:26px;">${line}</div>`).join(''))
    : '';

  const food = report.meals.length
    ? tile(
        `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;color:${P.muted};padding-bottom:4px;">FOOD</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${report.meals
          .map((meal, i) => {
            const extra = meal.foods.length - MAX_FOODS;
            const foods = meal.foods.slice(0, MAX_FOODS).join(', ') + (extra > 0 ? ` +${extra} more` : '');
            const border = i > 0 ? `border-top:1px solid ${P.line};` : '';
            return `<tr><td style="${border}padding:9px 0;"><div style="font-size:14px;font-weight:bold;color:${P.ink};">${esc(MEAL_NAMES[meal.mealType] ?? meal.mealType)}</div><div style="font-size:12px;color:${P.muted};line-height:18px;">${esc(foods)}</div></td><td align="right" valign="top" style="${border}padding:9px 0;font-size:14px;font-weight:bold;color:${P.ink};white-space:nowrap;">${num(meal.caloriesKcal)} kcal</td></tr>`;
          })
          .join('')}</table>`,
      )
    : tile(`<div style="font-size:14px;color:${P.muted};text-align:center;">Nothing was logged on this day.</div>`);

  const cheer = `<tr><td style="padding:0 14px 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${P.brandDeep};background:linear-gradient(135deg,${P.brandDeep},#2A9466);border-radius:16px;"><tr><td bgcolor="${P.brand}" style="border-radius:16px;padding:16px 18px;font-size:16px;font-weight:bold;color:#FFFFFF;line-height:23px;"><span style="color:${P.lime};">&#9829;</span>&nbsp; ${esc(insights.motivation)}</td></tr></table></td></tr>`;

  const html = `<div style="background:${P.page};padding:24px 12px;font-family:${FONT};">
  <table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:${P.paper};border-radius:24px;">
    ${hero}
    <tr><td style="height:14px;font-size:0;line-height:0;">&nbsp;</td></tr>
    ${list('What went well', insights.good, P.brand, P.brandSoft)}
    ${list('What to work on', insights.bad, P.warn, P.warnSoft)}
    ${list(planTitle, insights.tips, P.plan, P.planSoft)}
    ${macroTile}
    ${waterTile}
    ${movedTile}
    ${food}
    ${cheer}
    <tr><td align="center" style="padding:0 14px 18px;font-size:12px;color:${P.muted};line-height:18px;">The full report is attached as a PDF.<br>${esc(TURN_OFF)}</td></tr>
  </table>
</div>`;

  const section = (title: string, items: Insight[]) => (items.length ? [`${title}:`, ...items.map(i => `- ${i.text}`), ''] : []);
  const text = [
    report.firstName ? `Hi ${report.firstName},` : 'Hi,',
    '',
    insights.headline,
    '',
    ...section('What went well', insights.good),
    ...section('What to work on', insights.bad),
    ...section(planTitle, insights.tips),
    `Calories: ${num(eaten)}${goal > 0 ? ` of ${num(goal)}` : ''} kcal`,
    `Protein: ${num(totals.proteinG)} g, carbs: ${num(totals.carbsG)} g, fat: ${num(totals.fatG)} g`,
    `Water: ${litres(water.totalMl)}${water.goalMl > 0 ? ` of ${litres(water.goalMl)}` : ''} L`,
    ...(exercise.steps > 0 ? [`Steps: ${num(exercise.steps)}`] : []),
    ...(exercise.burnedKcal > 0 ? [`Burned: ${num(exercise.burnedKcal)} kcal`] : []),
    '',
    insights.motivation,
    '',
    `Report for ${report.date}. The full report is attached as a PDF.`,
    '',
    TURN_OFF,
  ].join('\n');

  const subject = `Your day on GetFit 360: ${num(eaten)} kcal, ${num(totals.proteinG)} g protein`;
  return { subject, html, text };
}
