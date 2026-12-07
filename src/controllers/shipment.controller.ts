import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as shipmentService from "../services/shipment.service";
import { getShipmentContractUrl, getShipmentContractPresigned } from "../services/shipment.service";
import asyncHandler from "../utils/asyncHandler";
import { buildSuccessResponse } from "../utils/http.helper";

export const createShipment = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await shipmentService.createShipment(req.user!.id, req.body);

    return res
      .status(httpStatus.CREATED)
      .json(buildSuccessResponse(result, "Shipment created successfully"));
  },
);

export const listMyShipments = asyncHandler(
  async (req: Request, res: Response) => {
    const status = req.query.status as string | undefined;
    const result = await shipmentService.listMyShipments(req.user!.id, status);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Shipments fetched successfully"));
  },
);

export const getShipmentById = asyncHandler(
  async (req: Request, res: Response) => {
    const { shipmentId } = req.params as { shipmentId: string };
    const result = await shipmentService.getShipmentById(req.user!.id, shipmentId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Shipment fetched successfully"));
  },
);

export const trackShipment = asyncHandler(
  async (req: Request, res: Response) => {
    const { shipmentId } = req.params as { shipmentId: string };
    const result = await shipmentService.trackShipment(req.user!.id, shipmentId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Shipment tracking fetched successfully"));
  },
);

export const customerConfirmReceipt = asyncHandler(
  async (req: Request, res: Response) => {
    const { shipmentId } = req.params as { shipmentId: string };
    const result = await shipmentService.customerConfirmReceipt(req.user!.id, shipmentId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Receipt confirmed successfully"));
  },
);

export const submitShipmentRating = asyncHandler(
  async (req: Request, res: Response) => {
    const { shipmentId } = req.params as { shipmentId: string };
    await shipmentService.submitRating(req.user!.id, shipmentId, req.body);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(null, "Rating submitted successfully"));
  },
);

export const getPriceEstimate = asyncHandler(
  async (req: Request, res: Response) => {
    const estimate = await shipmentService.getLegacyPriceEstimate(req.body);

    return res.status(httpStatus.OK).json(
      buildSuccessResponse(
        estimate,
        "Price estimated successfully",
      ),
    );
  },
);

export const getShipmentContract = asyncHandler(
  async (req: Request, res: Response) => {
    const { shipmentId } = req.params as { shipmentId: string };
    const url = await getShipmentContractUrl(req.user!.id, shipmentId);
    if (!url) {
      return res.status(httpStatus.NOT_FOUND).json(buildSuccessResponse(null, "Contract not found"));
    }
    // return JSON with URL (clients can redirect or GET)
    return res.status(httpStatus.OK).json(buildSuccessResponse({ url }, "Contract URL fetched"));
  },
);

export const getActiveShipmentCount = asyncHandler(
  async (req: Request, res: Response) => {
    const count = await shipmentService.getActiveShipmentCount(req.user!.id);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse({ count }, "Active shipment count fetched"));
  },
);

export const getShipmentContractSigned = asyncHandler(
  async (req: Request, res: Response) => {
    const { shipmentId } = req.params as { shipmentId: string };
    const signedUrl = await getShipmentContractPresigned(req.user!.id, shipmentId);
    return res.status(httpStatus.OK).json(buildSuccessResponse({ url: signedUrl }, "Presigned contract URL"));
  },
);
