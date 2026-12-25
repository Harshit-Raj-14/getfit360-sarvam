// The report as a file: a picture (PNG) or a PDF, made on demand from the report data.
// Nothing is stored; both come from the one template in reportTemplate.ts.

import { Resvg } from '@resvg/resvg-js';
import { ReportSnapshot } from './reportSnapshot';
import { renderReportSvg } from './reportTemplate';

export type ReportFormat = 'image' | 'pdf';

/** Pixels per unit of the template: sharp on a phone screen and in print. */
const SCALE = 3;

// The typeface travels with the server (an npm package), so the report looks the same on every host.
// Each path is written out in full so that hosts which pack only the files a server uses
// (Vercel does) can see these three and take them along.
const FONT_FILES = [
  require.resolve('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
  require.resolve('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
  require.resolve('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf'),
];

export interface ReportFile {
  data: Buffer;
  contentType: 'image/png' | 'application/pdf';
  filename: string;
}

function renderPng(report: ReportSnapshot): { png: Buffer; width: number; height: number } {
  const { svg, width, height } = renderReportSvg(report);
  const image = new Resvg(svg, {
    fitTo: { mode: 'width', value: width * SCALE },
    font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Inter' },
  }).render();
  return { png: image.asPng(), width, height };
}

/** One page, exactly the size of the report, so nothing is cut or left blank. */
async function renderPdf(report: ReportSnapshot): Promise<Buffer> {
  const { png, width, height } = renderPng(report);
  // Loaded when a PDF is first asked for, not when the server starts.
  const { PDFDocument } = require('pdf-lib') as typeof import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(`GetFit 360 report for ${report.date}`);
  pdf.setCreator('GetFit 360');
  const page = pdf.addPage([width, height]);
  page.drawImage(await pdf.embedPng(png), { x: 0, y: 0, width, height });
  return Buffer.from(await pdf.save());
}

export async function renderReportFile(report: ReportSnapshot, format: ReportFormat): Promise<ReportFile> {
  const name = `getfit360-report-${report.date}`;
  if (format === 'pdf') return { data: await renderPdf(report), contentType: 'application/pdf', filename: `${name}.pdf` };
  return { data: renderPng(report).png, contentType: 'image/png', filename: `${name}.png` };
}
