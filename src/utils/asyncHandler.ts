import type { NextFunction, Response, Request } from "express";

/**
 * Wraps an async function and passes any caught errors to the next middleware.
 */
const asyncHandler =
  (fun: Function) => (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fun(req, res, next)).catch((error) => next(error));
  };

export default asyncHandler;
