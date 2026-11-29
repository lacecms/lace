import {
  GetObjectCommand,
  ListObjectsV2Command,
  type ListObjectsV2CommandInput,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandOutput,
} from "@aws-sdk/client-s3";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { MediaCatalog } from "./catalog.js";
import { BackupFailure } from "./failure.js";
import type { ObjectMetadata, ObjectPayload } from "./manifest-schema.js";
import { canonicalJson, openPrivateFile, samePayload, sha256, transferPayload } from "./payload.js";
import type { BackupTarget } from "./target.js";

function metadata(object: GetObjectCommandOutput): ObjectMetadata {
  return {
    cacheControl: object.CacheControl,
    contentDisposition: object.ContentDisposition,
    contentEncoding: object.ContentEncoding,
    contentLanguage: object.ContentLanguage,
    contentType: object.ContentType,
    expires: object.Expires?.toISOString(),
    user: object.Metadata ?? {},
  };
}

export class BackupObjects {
  private readonly client: S3Client;
  private readonly bucket: string;

  public constructor(
    target: Pick<BackupTarget, "bucket" | "timeout">,
    private readonly signal: AbortSignal,
  ) {
    const { name, ...settings } = target.bucket;
    this.bucket = name;
    this.client = new S3Client({
      ...settings,
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      maxAttempts: 1,
    });
    this.timeout = target.timeout;
  }

  private readonly timeout: number;

  public close(): void {
    this.client.destroy();
  }

  private operationSignal(): AbortSignal {
    return AbortSignal.any([this.signal, AbortSignal.timeout(this.timeout)]);
  }

  public async verifyBucket(expected: "accessible" | "empty"): Promise<void> {
    const { IsTruncated, KeyCount, Contents } = await this.listPage({ MaxKeys: 1 });
    if (
      IsTruncated === undefined ||
      KeyCount === undefined ||
      !Number.isSafeInteger(KeyCount) ||
      KeyCount < 0
    )
      throw new BackupFailure(
        "invalid-bucket-listing",
        "Check the selected bucket and S3 listing support.",
      );
    if (expected === "empty" && (Contents?.length || IsTruncated || KeyCount > 0))
      throw new BackupFailure("nonempty-bucket", "Choose a separate, empty media bucket.");
  }

  private async listPage(options: Omit<ListObjectsV2CommandInput, "Bucket">) {
    try {
      return await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, ...options }), {
        abortSignal: this.operationSignal(),
      });
    } catch {
      throw new BackupFailure(
        "bucket-list-failed",
        "Check the selected private bucket, its endpoint and list permissions.",
      );
    }
  }

  private async *list() {
    let continuation: string | undefined;
    const seen = new Set<string>();
    do {
      const response = await this.listPage({
        ContinuationToken: continuation,
        EncodingType: "url",
      });
      if (response.IsTruncated === undefined)
        throw new BackupFailure(
          "invalid-bucket-listing",
          "Check the selected bucket and S3 listing support.",
        );
      for (const { Key, Size, ETag } of response.Contents ?? []) {
        if (!Key || Size === undefined || !Number.isSafeInteger(Size) || Size < 0)
          throw new BackupFailure(
            "invalid-bucket-listing",
            "Inspect the media bucket listing and retry the capture.",
          );
        const key = response.EncodingType === "url" ? decodeURIComponent(Key) : Key;
        if (!key.startsWith("media-thumbnails/")) yield { key, size: Size, etag: ETag };
      }
      if (!response.IsTruncated) return;
      continuation = response.NextContinuationToken;
      if (!continuation || seen.has(continuation))
        throw new BackupFailure(
          "invalid-bucket-pagination",
          "Check that the provider supports paginated S3 listings.",
        );
      seen.add(continuation);
    } while (continuation);
  }

  private async download(key: string, size: number, destination?: string, etag?: string) {
    const abortSignal = this.operationSignal();
    const response = await this.client
      .send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          IfMatch: etag,
        }),
        { abortSignal },
      )
      .catch(() => {
        throw new BackupFailure(
          "media-download-failed",
          "Check access to the selected bucket and its original media.",
        );
      });
    const body = response.Body;
    if (!(body instanceof Readable) || response.ContentLength !== size) {
      if (body instanceof Readable) body.destroy();
      throw new BackupFailure(
        "media-length-mismatch",
        "Check that the original media still matches its recorded length.",
      );
    }
    const payload = await transferPayload(body, abortSignal, destination, size);
    return { ...payload, metadata: metadata(response) };
  }

  public async capture(directory: string, catalog: MediaCatalog): Promise<ObjectPayload[]> {
    const objects: ObjectPayload[] = [];
    const byKey = new Map<string, ObjectPayload>();
    for await (const { key, size, etag } of this.list()) {
      const blob = sha256(key);
      const object = {
        key,
        blob,
        ...(await this.download(key, size, join(directory, blob), etag)),
      };
      objects.push(object);
      byKey.set(key, object);
    }
    for (const [key, original] of catalog.originals) {
      const object = byKey.get(key);
      if (
        !object ||
        object.size !== original.size ||
        (original.sha256 !== null && object.sha256 !== original.sha256)
      )
        throw new BackupFailure(
          "original-media-mismatch",
          "Check that each active media record has its matching original in the selected bucket.",
        );
    }
    return objects.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  public async put(directory: string, object: ObjectPayload): Promise<void> {
    const file = await openPrivateFile(join(directory, object.blob));
    const body = file.createReadStream({ autoClose: false });
    try {
      const delivery = object.metadata;
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: object.key,
          Body: body,
          ContentLength: object.size,
          IfNoneMatch: "*",
          ContentType: delivery.contentType,
          CacheControl: delivery.cacheControl,
          ContentDisposition: delivery.contentDisposition,
          ContentEncoding: delivery.contentEncoding,
          ContentLanguage: delivery.contentLanguage,
          Expires: delivery.expires === undefined ? undefined : new Date(delivery.expires),
          Metadata: delivery.user,
        }),
        { abortSignal: this.operationSignal() },
      );
    } catch {
      throw new BackupFailure(
        "media-upload-failed",
        "Check write permissions, conditional creation support and object limits for the destination bucket.",
      );
    } finally {
      body.destroy();
      await file.close();
    }
  }

  public async verifyObject(object: ObjectPayload): Promise<void> {
    const readback = await this.download(object.key, object.size);
    if (
      !samePayload(readback, object) ||
      canonicalJson(readback.metadata) !== canonicalJson(object.metadata)
    )
      throw new BackupFailure(
        "media-readback-mismatch",
        "Inspect the restored originals and their delivery metadata.",
      );
  }
}
