import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as imgbbService from "../services/imgbb.service";
import asyncHandler from "../utils/asyncHandler";
import CustomError from "../utils/customError";
import { buildSuccessResponse } from "../utils/http.helper";
import { assertMagicBytesMatch } from "../utils/imageMagicBytes";

export const uploadImage = asyncHandler(async (req: Request, res: Response) => {
  const file = (req as any).file as Express.Multer.File | undefined;

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "No image file provided (field 'image')",
    );
  }

  assertMagicBytesMatch(file.buffer, file.mimetype);

  const result = await imgbbService.uploadImage(file.buffer, file.originalname);

  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Image uploaded successfully"));
});