import httpStatus from "http-status";
import type { Request, Response } from "express";
import asyncHandler from "../../../utils/asyncHandler";
import { buildSuccessResponse } from "../../../utils/http.helper";
import * as service from "../services/pricing.admin.service";

export const getAdminPricingCatalog = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getAdminPricingCatalog();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Pricing catalog fetched"));
});

// Vehicles
export const getVehicleCategories = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getVehicleCategories();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Vehicle categories fetched"));
});

export const upsertVehicleCategory = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.upsertVehicleCategory(req.body, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Vehicle category saved"));
});

export const deleteVehicleCategory = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.deleteVehicleCategory(req.params.id as string, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Vehicle category deleted"));
});

// Units
export const getUnits = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getUnits();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Units fetched"));
});

export const upsertUnit = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.upsertUnit(req.body, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Unit saved"));
});

export const deleteUnit = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.deleteUnit(req.params.id as string, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Unit deleted"));
});

// Materials
export const getMaterials = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getMaterials();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Material categories fetched"));
});

export const upsertMaterialCategory = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.upsertMaterialCategory(req.body, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Material category saved"));
});

export const deleteMaterialCategory = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.deleteMaterialCategory(req.params.id as string, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Material category deleted"));
});

// Rates
export const getItemRates = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getItemRates();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Item rates fetched"));
});

export const upsertItemRate = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.upsertItemRate(req.body, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Item rate saved"));
});

export const deleteItemRate = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.deleteItemRate(req.params.id as string, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Item rate deleted"));
});

// Trip Rules
export const getTripRules = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getTripRules();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Trip rules fetched"));
});

export const upsertTripRule = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.upsertTripRule(req.body.key, req.body.value, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Trip rule saved"));
});

export const updateTripRulesBatch = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.updateTripRulesBatch(req.body.rules, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Trip rules updated"));
});

// Preview
export const previewQuote = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.previewQuote(req.body);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Preview quote generated"));
});

// Versions
export const getPricingVersions = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getPricingVersions();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Pricing versions fetched"));
});

export const createPricingVersion = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.createPricingVersion(req.body?.notes, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Pricing version created"));
});

export const publishPricingVersion = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const result = await service.publishPricingVersion(req.params.id as string, adminUserId);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Pricing version published"));
});

// Audit
export const getPricingAudit = asyncHandler(async (req: Request, res: Response) => {
  const limit = req.query.limit ? Number(req.query.limit) : 100;
  const result = await service.getPricingAudit(limit);
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Pricing audit fetched"));
});

// Market Performance & Calibration (Spec §14)
export const getMarketPerformance = asyncHandler(async (_req: Request, res: Response) => {
  const result = await service.getMarketPerformance();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Market performance fetched successfully"));
});
