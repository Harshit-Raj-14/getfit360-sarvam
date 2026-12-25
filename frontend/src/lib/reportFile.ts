import { cacheDirectory, EncodingType, writeAsStringAsync } from 'expo-file-system/legacy';
import { api } from '@/api/client';
import type { ReportFormat } from '@/api/types';

interface ReportFile {
  filename: string;
  contentType: string;
  base64: string;
}

/**
 * The day's report as a file on this phone, ready to hand to another app. The server draws it
 * from the day's data when asked; nothing is kept there, and this copy sits in the cache.
 */
export async function fetchReportFile(date: string, format: ReportFormat): Promise<{ uri: string; mimeType: string }> {
  const file = await api.get<ReportFile>(`/reports/daily/file?date=${date}&format=${format}&encoding=base64`);
  const uri = `${cacheDirectory}${file.filename}`;
  await writeAsStringAsync(uri, file.base64, { encoding: EncodingType.Base64 });
  return { uri, mimeType: file.contentType };
}
