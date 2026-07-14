import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { config } from '../config';

export interface UploadResult {
  key: string;
  url: string;
}

/**
 * Storage is behind an interface so the "download from Meta's CDN, upload to
 * our own storage" step doesn't care whether the backing store is local disk
 * (this take-home) or S3/GCS (production). Swapping drivers is a one-line
 * change in createStorageDriver().
 */
export interface StorageDriver {
  uploadFromUrl(sourceUrl: string, key: string): Promise<UploadResult>;
}

class LocalStorageDriver implements StorageDriver {
  private baseDir: string;

  constructor(baseDir = config.storage.localDir) {
    this.baseDir = baseDir;
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  async uploadFromUrl(sourceUrl: string, key: string): Promise<UploadResult> {
    const response = await axios.get(sourceUrl, { responseType: 'arraybuffer', timeout: 30000 });
    const filePath = path.join(this.baseDir, key);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, response.data);

    return {
      key,
      url: `${config.storage.publicBaseUrl}/${key}`,
    };
  }
}

/*
 * A production build would add an S3StorageDriver here implementing the same
 * uploadFromUrl(sourceUrl, key) interface (stream the response body straight
 * into a PutObjectCommand instead of buffering, add content-type detection,
 * etc.), selected via STORAGE_DRIVER=s3. Left out to keep the scope of this
 * exercise focused, but the interface is designed so that's a pure addition,
 * not a refactor.
 */

export function createStorageDriver(): StorageDriver {
  switch (config.storage.driver) {
    case 'local':
    default:
      return new LocalStorageDriver();
  }
}
