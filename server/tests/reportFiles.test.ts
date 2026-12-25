import { describe, expect, it } from 'vitest';
import { renderReportEmail } from '../src/lib/reportEmail';
import { renderReportFile } from '../src/lib/reportFiles';
import { routeShape, summariseActivities } from '../src/lib/reportActivities';
import { buildInsights } from '../src/lib/reportInsights';
import { ReportSnapshot } from '../src/lib/reportSnapshot';
import { renderReportSvg } from '../src/lib/reportTemplate';
import { emptyTotals } from '../src/lib/totals';

const targets = { caloriesKcal: 2000, proteinG: 110, carbsG: 240, fatG: 56, sugarG: 50, fiberG: 28, sodiumMg: 2300 };

function snapshot(over: Partial<ReportSnapshot> = {}): ReportSnapshot {
  const totals = { caloriesKcal: 2460, proteinG: 72, carbsG: 318, fatG: 92, sugarG: 68, fiberG: 22, sodiumMg: 2100 };
  const meals = [
    { mealType: 'lunch', caloriesKcal: 1480, foods: ['Rajma', 'Rice <b>', 'Curd & "pickle"'] },
    { mealType: 'dinner', caloriesKcal: 980, foods: ['Paneer butter masala', 'Naan'] },
  ];
  const water = { totalMl: 1500, goalMl: 2500, goalMet: false };
  const exercise = { burnedKcal: 120, minutes: 25, steps: 8640 };
  return {
    date: '2026-10-03',
    firstName: 'Harshit',
    totals,
    targets,
    remaining: { ...targets, caloriesKcal: -340 },
    water,
    exercise,
    streak: 6,
    meals,
    insights: buildInsights({
      date: '2026-10-03',
      dayOver: true,
      firstName: 'Harshit',
      goalType: 'lose',
      dietPreference: 'vegetarian',
      mealsLogged: 2,
      totals,
      targets,
      byMealType: meals.map(m => ({ mealType: m.mealType, totals: { ...emptyTotals(), caloriesKcal: m.caloriesKcal } })),
      water,
      exercise,
      activities: [],
      streak: 6,
    }),
    ...over,
  };
}

describe('report files', () => {
  it('draws the report from its data, with user text made safe', () => {
    const { svg, height } = renderReportSvg(snapshot());
    expect(height).toBeGreaterThan(600);
    expect(svg).toContain("Harshit's day");
    expect(svg).toContain('What to work on'.toUpperCase());
    expect(svg).toContain('Rice &lt;b&gt;');
    expect(svg).not.toContain('Rice <b>');
  });

  it('shows what was done, the water drunk and the path of a tracked run', () => {
    const activities = summariseActivities(
      [
        { id: 'a', activity: 'cycling', durationMin: 20, caloriesKcal: 140 },
        { id: 'b', activity: 'cycling', durationMin: 25, caloriesKcal: 180 },
        { id: 'c', activity: 'running', durationMin: 24, caloriesKcal: 210 },
        { id: 'd', activity: 'steps_auto', durationMin: null, caloriesKcal: 90 },
      ],
      [{ exerciseLogId: 'c', distanceM: 3200 }],
    );
    // Two rides are one entry; counted steps are not an activity.
    expect(activities).toEqual([
      { key: 'cycling', label: 'Cycling', minutes: 45, caloriesKcal: 320, distanceM: 0 },
      { key: 'running', label: 'Running', minutes: 24, caloriesKcal: 210, distanceM: 3200 },
    ]);

    const route = [
      { lat: 28.6, lng: 77.2, t: 0, seg: 0 },
      { lat: 28.604, lng: 77.2, t: 1, seg: 0 },
      { lat: 28.604, lng: 77.206, t: 2, seg: 1 },
      { lat: 28.6, lng: 77.206, t: 3, seg: 1 },
    ];
    const path = routeShape(route);
    // Only the shape is kept: every point sits in the 100 x 100 box, one line per stretch.
    expect(path).toHaveLength(2);
    expect(path.flat().every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 100)).toBe(true);
    expect(JSON.stringify(path)).not.toContain('28.6');

    const { svg } = renderReportSvg(
      snapshot({ activities, runs: [{ kind: 'run', title: 'Morning run', distanceM: 3200, durationS: 1440, caloriesKcal: 210, path }] }),
    );
    expect(svg).toContain('>Cycling<');
    expect(svg).toContain('RUN TRACKED');
    expect(svg).toContain('3.20 km');
    expect(svg).toContain('60% of the goal, 1.0 L to go');
  });

  it('makes a picture and a one-page PDF', async () => {
    const image = await renderReportFile(snapshot(), 'image');
    expect(image.contentType).toBe('image/png');
    expect(image.filename).toBe('getfit360-report-2026-10-03.png');
    expect(image.data.subarray(1, 4).toString()).toBe('PNG');

    const pdf = await renderReportFile(snapshot(), 'pdf');
    expect(pdf.filename).toBe('getfit360-report-2026-10-03.pdf');
    expect(pdf.data.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('writes the email in the look of the report, with user text made safe', () => {
    const mail = renderReportEmail(snapshot({ activities: [{ key: 'cycling', label: 'Cycling', minutes: 45, caloriesKcal: 320, distanceM: 0 }] }));
    expect(mail.subject).toBe('Your day on GetFit 360: 2,460 kcal, 72 g protein');
    for (const part of ["Harshit's day", 'WHAT WENT WELL', 'WHAT TO WORK ON', 'PLAN FOR TOMORROW', 'Cycling', '1.5 L', '8,640', 'attached as a PDF']) {
      expect(mail.html).toContain(part);
    }
    expect(mail.html).toContain('Rice &lt;b&gt;');
    expect(mail.html).not.toContain('Rice <b>');
    // Email programs drop these, so the email must not rely on them.
    expect(mail.html).not.toMatch(/<svg|display:\s*flex|<style/);
    expect(mail.text).toContain('What to work on:');
    expect(mail.text).toContain(snapshot().insights.motivation);
  });

  it('still draws a day with no goal, no meals and no name', () => {
    const empty = snapshot({ firstName: null, targets: null, remaining: null, meals: [], totals: emptyTotals() });
    const { svg } = renderReportSvg(empty);
    expect(svg).toContain('My day');
    expect(svg).toContain('Nothing was logged on this day.');
    const mail = renderReportEmail(empty);
    expect(mail.html).toContain('Your day');
    expect(mail.html).toContain('Nothing was logged on this day.');
  });
});
