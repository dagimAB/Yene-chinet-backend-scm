import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as earningsService from "../services/earnings.service";
import asyncHandler from "../utils/asyncHandler";
import CustomError from "../utils/customError";
import { buildSuccessResponse } from "../utils/http.helper";

const getAuthenticatedUser = (req: Request) => {
  const user = req.user;
  if (!user) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Not authenticated");
  }
  return user;
};

export const getEarningsSummary = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const result = await earningsService.getEarningsSummary(user.id);

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Earnings summary fetched successfully"),
      );
  },
);

export const getWallet = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const result = await earningsService.getWallet(user.id);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Wallet details fetched successfully"));
  },
);

export const getTransactions = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const result = await earningsService.getTransactions(user.id, req.query as any);

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Transactions fetched successfully"),
      );
  },
);

export const getWithdrawals = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const result = await earningsService.getWithdrawals(user.id, req.query as any);

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Withdrawals fetched successfully"),
      );
  },
);

export const withdrawFunds = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const result = await earningsService.withdraw(user.id, req.body);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Withdrawal completed successfully"));
  },
);
