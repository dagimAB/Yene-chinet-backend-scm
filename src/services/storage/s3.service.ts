import config from "../../config/config";

const s3Config = config.contracts.s3 || {};

const getS3Client = async () => {
  const { S3Client } = await import("@aws-sdk/client-s3");

  return new S3Client({
    forcePathStyle: true,
    region: s3Config.region || undefined,
    endpoint: s3Config.endpoint || undefined,
    credentials:
      s3Config.accessKeyId && s3Config.secretAccessKey
        ? {
            accessKeyId: s3Config.accessKeyId,
            secretAccessKey: s3Config.secretAccessKey,
          }
        : undefined,
  });
};

/**
 * Builds a browser-fetchable object URL.
 *
 * Supabase (and other S3-compatible gateways) expose the S3 API under
 * `/storage/v1/s3`, but publicly readable objects live under
 * `/storage/v1/object/public/<bucket>/<key>`. Using the API path yields a URL
 * that 404s or 403s in a browser, so normalise the two shapes here.
 */
const buildPublicUrl = (bucket: string, key: string): string => {
  const endpoint = s3Config.endpoint?.replace(/\/$/, "");
  if (!endpoint) return `/${bucket}/${key}`;

  if (/\/s3$/i.test(endpoint)) {
    return `${endpoint.replace(/\/s3$/i, "")}/object/public/${bucket}/${key}`;
  }

  return `${endpoint}/${bucket}/${key}`;
};

export const uploadBuffer = async (
  bucket: string,
  key: string,
  buffer: Buffer,
  contentType = "application/pdf",
): Promise<{
  url: string;
  key: string;
  bucket: string;
  size: number;
  contentType: string;
}> => {
  const [{ PutObjectCommand }, client] = await Promise.all([
    import("@aws-sdk/client-s3"),
    getS3Client(),
  ]);

  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: buffer,
    ContentType: contentType,
  });

  await client.send(cmd);

  const publicUrl = buildPublicUrl(bucket, key);

  return { url: publicUrl, key, bucket, size: buffer.length, contentType };
};

export const presignGetObject = async (
  bucket: string,
  key: string,
  expiresIn = 60,
) => {
  const [{ GetObjectCommand }, { getSignedUrl }, client] = await Promise.all([
    import("@aws-sdk/client-s3"),
    import("@aws-sdk/s3-request-presigner"),
    getS3Client(),
  ]);

  const cmd = new GetObjectCommand({ Bucket: bucket, Key: key });
  return getSignedUrl(client, cmd, { expiresIn });
};

export const generateUploadUrl = async (
  bucket: string,
  key: string,
  contentType: string,
  expiresIn = 3600,
  maxContentLength?: number,
): Promise<{ uploadUrl: string; publicUrl: string }> => {
  const [{ PutObjectCommand }, { getSignedUrl }, client] = await Promise.all([
    import("@aws-sdk/client-s3"),
    import("@aws-sdk/s3-request-presigner"),
    getS3Client(),
  ]);

  const cmd = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    // The S3 presigner treats `content-type` as unsignable, so the declared type
    // cannot be bound to the signature. `content-length` IS signable, so we bind
    // an exact size instead: it caps the object at the limit we validated and
    // prevents an unbounded upload to storage.
    ...(maxContentLength !== undefined ? { ContentLength: maxContentLength } : {}),
  });

  const uploadUrl = await getSignedUrl(client, cmd, { expiresIn });

  return { uploadUrl, publicUrl: buildPublicUrl(bucket, key) };
};

export default { uploadBuffer, presignGetObject, generateUploadUrl };
