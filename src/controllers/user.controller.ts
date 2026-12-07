import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as userService from "../services/user.service";
import asyncHandler from "../utils/asyncHandler";
import { buildSuccessResponse } from "../utils/http.helper";

export const getCurrentUser = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await userService.getCurrentUser((req as any).user!.id);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "User details fetched successfully"));
  },
);

export const updateCurrentUser = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await userService.updateCurrentUser(
      (req as any).user!.id,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "User details updated successfully"));
  },
);

export const getCurrentUserProfilePicture = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await userService.getCurrentUserProfilePicture(
      (req as any).user!.id,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(
          result,
          "User profile picture fetched successfully",
        ),
      );
  },
);

export const updateCurrentUserProfilePicture = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await userService.updateCurrentUserProfilePicture(
      (req as any).user!.id,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(
          result,
          "User profile picture updated successfully",
        ),
      );
  },
);

export const removeCurrentUserProfilePicture = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await userService.removeCurrentUserProfilePicture(
      (req as any).user!.id,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(
          result,
          "User profile picture removed successfully",
        ),
      );
  },
);
