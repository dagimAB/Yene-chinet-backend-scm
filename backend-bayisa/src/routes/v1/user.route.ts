import { Router } from "express";
import {
  getCurrentUser,
  updateCurrentUser,
  getCurrentUserProfilePicture,
  updateCurrentUserProfilePicture,
  removeCurrentUserProfilePicture,
} from "../../controllers/user.controller";
import { authenticate } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation";
import { updateCurrentUserSchema } from "../../validations/user.validation";

const router = Router();

router.get("/me", authenticate, getCurrentUser);
router.patch("/me", authenticate, validate(updateCurrentUserSchema), updateCurrentUser);
router.get("/me/profile-picture", authenticate, getCurrentUserProfilePicture);
router.patch("/me/profile-picture", authenticate, updateCurrentUserProfilePicture);
router.delete("/me/profile-picture", authenticate, removeCurrentUserProfilePicture);

export default router;
