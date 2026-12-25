// File storage contract. Features depend on this, never on a vendor SDK.

export interface StorageProvider {
  /** A short-lived URL the app can PUT a file to directly. */
  createUploadUrl(path: string): Promise<string>;
  /** A short-lived URL to read a private file. */
  createDownloadUrl(path: string, expiresInSec: number): Promise<string>;
  /** The file itself, for server-side processing. */
  download(path: string): Promise<{ data: Buffer; contentType: string }>;
}
