import axios from "axios";
import httpStatus from "http-status";
import config from "../config/config";
import logger from "../config/logger";
import CustomError from "../utils/customError";

const IMGBB_UPLOAD_URL = "https://api.imgbb.com/1/upload";
const IMGBB_TIMEOUT_MS = 30_000;

export interface UploadedImage {
  url: string;
  display_url: string;
}

interface ImgBbSuccessResponse {
  data?: {
    url?: string;
    display_url?: string;
  };
}

export const uploadImage = async (
  buffer: Buffer,
  originalName?: string,
): Promise<UploadedImage> => {
  const apiKey = config.imgbb.apiKey;
  if (!apiKey) {
    throw new CustomError(
      httpStatus.SERVICE_UNAVAILABLE,
      "Image upload service is not configured",
    );
  }

  const form = new FormData();
  form.append("key", apiKey);
  form.append("image", buffer.toString("base64"));

  let result: ImgBbSuccessResponse;
  try {
    const response = await axios.postForm<ImgBbSuccessResponse>(IMGBB_UPLOAD_URL, form, {
      timeout: IMGBB_TIMEOUT_MS,
      maxContentLength: 1024 * 1024 * 10,
    });
    result = response.data;
  } catch (err) {
    logger.error({ err, originalName }, "ImgBB proxy: upstream upload failed");
    throw new CustomError(
      httpStatus.BAD_GATEWAY,
      "Image hosting service is temporarily unavailable",
    );
  }

  const url = result?.data?.url;
  const displayUrl = result?.data?.display_url ?? url ?? "";

  if (!url) {
    throw new CustomError(
      httpStatus.BAD_GATEWAY,
      "Image hosting service did not return a URL",
    );
  }

  return { url, display_url: displayUrl };
};