import { S3Client } from "@aws-sdk/client-s3";
import { nodeS3ClientConfig, type NodeMinioSettings } from "./minio-storage.js";

export function monitoredBackupStorage(
  settings: NodeMinioSettings,
  uncertain: () => void,
): S3Client {
  const client = new S3Client(nodeS3ClientConfig(settings));
  client.middlewareStack.add(
    (next, context) => async (args) => {
      try {
        return await next(args);
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata
          ?.httpStatusCode;
        if (
          (context.commandName === "PutObjectCommand" ||
            context.commandName === "DeleteObjectCommand") &&
          (status === undefined || status < 400 || status >= 500)
        )
          uncertain();
        throw error;
      }
    },
    { name: "laceBackupWriteSettlement", step: "deserialize" },
  );
  return client;
}
