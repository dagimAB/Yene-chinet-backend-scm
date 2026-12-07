import { Router } from "express";
import multer from "multer";
import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { uploadImage } from "../../controllers/upload.controller";
import { authenticate, authorizeRoles } from "../../middlewares/auth";
import { imgbbUploadRateLimiter } from "../../middlewares/rateLimiter";
import CustomError from "../../utils/customError";
import { assertAllowedImageMimeType } from "../../utils/imageMagicBytes";

const router = Router();

// Magic-byte verification cannot live in `fileFilter`: multer invokes it before
// the storage engine runs, so `file.buffer` is still undefined at that point.
// It is enforced in the controller instead, once the buffer is populated.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    try {
      assertAllowedImageMimeType(file.mimetype);
    } catch (err) {
      return cb(err as Error);
    }

    cb(null, true);
  },
});

const singleImage = (req: Request, res: Response, next: NextFunction) => {
  upload.single("image")(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return next(
            new CustomError(
              httpStatus.REQUEST_ENTITY_TOO_LARGE,
              "Image file must be 5MB or smaller",
            ),
          );
        }
        return next(new CustomError(httpStatus.BAD_REQUEST, err.message));
      }
      return next(err);
    }
    next();
  });
};

router.post(
  "/image",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  imgbbUploadRateLimiter,
  singleImage,
  uploadImage,
);

export default router;