import { Router } from "express";
import * as securityController from "../../controllers/security.controller";
import { authenticate, requireAdminRole } from "../../middlewares/auth";

const router = Router();

// All security routes require authenticated administrator access
router.use(authenticate, requireAdminRole);

// System security overview & health metrics
router.get("/overview", securityController.getOverview);

// Section 2: Audit Trails & Centralized Logging
router.get("/audit-logs", securityController.getAuditLogs);
router.get("/audit-logs/export", securityController.exportAuditLogs);

// Section 1.1: RBAC & Separation of Duties Workflow
router.get("/roles/matrix", securityController.getRoleMatrix);
router.get("/roles/requests", securityController.getPendingRoleRequests);
router.post("/roles/request-change", securityController.requestRoleChange);
router.post("/roles/approve-change", securityController.approveRoleChange);

// Section 1.3: Account Lockout & Brute-Force Management
router.get("/lockout/locked-accounts", securityController.getLockedAccounts);
router.post("/lockout/unlock", securityController.unlockAccount);

// Section 1.5: Multi-Factor Authentication (TOTP / 2FA)
router.post("/mfa/generate", securityController.generateMfa);

// Section 3: Data Backups & Disaster Recovery
router.post("/backup/trigger", securityController.triggerBackup);
router.post("/backup/test-restore", securityController.testRestore);

export default router;
