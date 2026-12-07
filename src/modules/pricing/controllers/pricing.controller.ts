import httpStatus from "http-status";
import crypto from "crypto";
import type { Request, Response } from "express";
import asyncHandler from "../../../utils/asyncHandler";
import { buildSuccessResponse } from "../../../utils/http.helper";
import { getPublicCatalog } from "../services/catalog.service";
import * as pricingService from "../services/pricing.service";

export const getPricingCatalog = asyncHandler(
  async (req: Request, res: Response) => {
    const catalog = await getPublicCatalog();
    const payload = buildSuccessResponse(
      catalog,
      "Pricing catalog fetched successfully",
    );
    const body = JSON.stringify(payload);
    const etag = `W/"${crypto.createHash("sha1").update(body).digest("base64url")}"`;

    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "public, max-age=60");

    if (req.headers["if-none-match"] === etag) {
      return res.status(httpStatus.NOT_MODIFIED).end();
    }

    return res.status(httpStatus.OK).json(payload);
  },
);

export const getPricingQuote = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await pricingService.getQuote(req.body);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Price quoted successfully"));
  },
);
