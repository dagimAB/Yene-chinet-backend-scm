import type { Request, Response } from "express";
import asyncHandler from "../../../../utils/asyncHandler";
import { buildSuccessResponse } from "../../../../utils/http.helper";
import { monitoringService } from "../../services/monitoring";
import { geolocationService } from "../../services/geo";
import prisma from "../../../../config/prisma";

export const opsController = {
  metrics: asyncHandler(async (_req: Request, res: Response) => {
    const pendingShipments = await prisma.freightRequest.count({ where: { status: "pending" } });
    const activeMatches = monitoringService.getActiveMatchCount();
    const totalMatches = monitoringService.getTotalMatchCount();
    const onlineDrivers = await geolocationService.getOnlineDriverCount();

    return res.json(buildSuccessResponse({ pendingShipments, activeMatches, totalMatches, onlineDrivers }, "Ops metrics"));
  }),
};
