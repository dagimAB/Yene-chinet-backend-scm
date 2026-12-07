import httpStatus from "http-status";
import CustomError from "./customError";

interface MagicByteProbe {
  /** Byte offset into the file where the signature must begin. */
  offset: number;
  /** Expected bytes, lowercase hex, exactly 2 characters per byte. */
  hex: string;
}

interface ImageMagicByteGuard {
  mimeType: string;
  /**
   * A file satisfies the guard only when every probe matches at its exact
   * offset. Probes within one guard are alternatives (any one may match) so
   * that variants such as GIF87a/GIF89a can both be accepted.
   */
  alternatives: MagicByteProbe[][];
}

const IMAGE_MAGIC_BYTE_GUARDS: ReadonlyArray<ImageMagicByteGuard> = [
  // JPEG: SOI marker FFD8 followed by a marker prefix FF.
  { mimeType: "image/jpeg", alternatives: [[{ offset: 0, hex: "ffd8ff" }]] },
  // PNG: the full 8-byte signature.
  { mimeType: "image/png", alternatives: [[{ offset: 0, hex: "89504e470d0a1a0a" }]] },
  // WebP: RIFF container at offset 0, "WEBP" chunk type at offset 8.
  { mimeType: "image/webp", alternatives: [[{ offset: 0, hex: "52494646" }, { offset: 8, hex: "57454250" }]] },
  // GIF: GIF87a or GIF89a.
  {
    mimeType: "image/gif",
    alternatives: [[{ offset: 0, hex: "474946383761" }], [{ offset: 0, hex: "474946383961" }]],
  },
];

export const ALLOWED_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set(
  IMAGE_MAGIC_BYTE_GUARDS.map((guard) => guard.mimeType),
);

export const assertAllowedImageMimeType = (mimeType: string): void => {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new CustomError(
      httpStatus.UNSUPPORTED_MEDIA_TYPE,
      "Only JPEG, PNG, WebP and GIF images are allowed",
    );
  }
};

const probeMatches = (buffer: Buffer, probe: MagicByteProbe): boolean => {
  const end = probe.offset + probe.hex.length / 2;
  if (buffer.length < end) return false;
  return buffer.subarray(probe.offset, end).toString("hex").toLowerCase() === probe.hex;
};

const guardMatches = (buffer: Buffer, guard: ImageMagicByteGuard): boolean =>
  guard.alternatives.some((probes) => probes.every((probe) => probeMatches(buffer, probe)));

export const assertMagicBytesMatch = (buffer: Buffer, mimeType: string): void => {
  const guard = IMAGE_MAGIC_BYTE_GUARDS.find((entry) => entry.mimeType === mimeType);

  // An empty or truncated buffer must never match: probeMatches enforces the
  // length, and a zero-length buffer fails every alternative.
  const matches = !!guard && buffer.length > 0 && guardMatches(buffer, guard);

  if (!matches) {
    throw new CustomError(
      httpStatus.UNSUPPORTED_MEDIA_TYPE,
      "File contents do not match the declared image type",
    );
  }
};