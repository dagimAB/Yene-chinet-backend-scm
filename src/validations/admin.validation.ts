import { z } from "zod";
import type { TripStatus } from "../types";

const TRIP_STATUS_VALUES = [
  "scheduled",
  "assigned",
  "driver_arriving",
  "cargo_picked",
  "in_transit",
  "arrived_at_dropoff",
  "delivered",
  "cancelled",
] as const satisfies readonly TripStatus[];

export const adminLoginSchema = z.object({
  body: z.object({
    email: z.string().trim().email("Valid admin email is required"),
    password: z.string().min(1, "Password is required"),
  }),
});

export const adminLogoutSchema = z.object({
  body: z.object({
    refreshToken: z.string().optional(),
  }).optional(),
});

export const getUsersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    role: z.enum(["customer", "driver", "fleet_owner", "admin", "company"]).optional(),
    status: z.enum(["pending", "verified", "rejected", "suspended"]).optional(),
    search: z.string().trim().optional(),
  }),
});

export const getUserByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid user ID"),
  }),
});

export const updateUserStatusSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid user ID"),
  }),
  body: z.object({
    status: z.enum(["pending", "verified", "rejected", "suspended"]),
  }),
});

export const getCustomersQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    search: z.string().trim().optional(),
  }),
});

export const getCustomerRequestsSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid customer user ID"),
  }),
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z.string().trim().optional(),
  }),
});

export const getOrganizationsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    search: z.string().trim().optional(),
  }),
});

export const getOrganizationByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid organization ID"),
  }),
});

export const getDriversQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    approvalStatus: z.enum(["pending", "verified", "rejected", "suspended"]).optional(),
    onlineStatus: z.preprocess(
      (v) => (v === "true" ? true : v === "false" ? false : v),
      z.boolean().optional(),
    ),
    isEligibleForMatching: z.preprocess(
      (v) => (v === "true" ? true : v === "false" ? false : v),
      z.boolean().optional(),
    ),
    search: z.string().trim().optional(),
  }),
});

export const getDriverByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid driver user ID"),
  }),
});

export const updateDriverSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid driver user ID"),
  }),
  body: z.object({
    isEligibleForMatching: z.boolean().optional(),
    penaltyBalance: z.number().optional(),
    organizationId: z.string().uuid().nullable().optional(),
    approvalStatus: z.enum(["pending", "verified", "rejected", "suspended"]).optional(),
  }),
});

export const getDocumentsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z.enum(["pending", "approved", "rejected", "expired"]).optional(),
    type: z.string().trim().optional(),
    userId: z.string().uuid().optional(),
    vehicleId: z.string().uuid().optional(),
  }),
});

export const reviewUserDocSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid document ID"),
  }),
  body: z.object({
    status: z.enum(["approved", "rejected", "pending", "expired"]),
    rejectionReason: z.string().trim().optional(),
  }),
});

export const reviewVehicleDocSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid document ID"),
  }),
  body: z.object({
    status: z.enum(["approved", "rejected", "pending", "expired"]),
    expiresAt: z.string().datetime().optional().nullable(),
    rejectionReason: z.string().trim().optional(),
  }),
});

export const getVehiclesQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    vehicleType: z.enum(["PICKUP", "MINI_TRUCK", "MEDIUM_TRUCK", "HEAVY_TRUCK"]).optional(),
    status: z.enum(["active", "inactive", "maintenance", "retired"]).optional(),
    organizationId: z.string().uuid().optional(),
    search: z.string().trim().optional(),
  }),
});

export const getVehicleByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid vehicle ID"),
  }),
});

export const updateVehicleStatusSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid vehicle ID"),
  }),
  body: z.object({
    status: z.enum(["active", "inactive", "maintenance", "retired"]),
  }),
});

export const getRequestsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z.string().trim().optional(),
    cargoType: z.string().trim().optional(),
    search: z.string().trim().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
  }),
});

export const getRequestByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid freight request ID"),
  }),
});

export const cancelRequestSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid freight request ID"),
  }),
  body: z.object({
    reason: z.string().trim().optional(),
  }),
});

export const getTripsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    // Accepts a single status or a comma-separated list, e.g.
    // ?status=in_transit or ?status=assigned,driver_arriving,in_transit
    status: z
      .string()
      .trim()
      .transform((value) =>
        value
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.enum(TRIP_STATUS_VALUES)).min(1))
      .optional(),
    driverId: z.string().uuid().optional(),
    vehicleId: z.string().uuid().optional(),
  }),
});

export const getTripByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid trip ID"),
  }),
});

export const getWalletsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    search: z.string().trim().optional(),
  }),
});

export const getTransactionsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    type: z.enum(["credit", "debit"]).optional(),
    category: z.enum(["trip_earning", "withdrawal", "bonus", "refund"]).optional(),
    walletId: z.string().uuid().optional(),
    search: z.string().trim().optional(),
  }),
});

export const adjustWalletSchema = z.object({
  params: z.object({
    userId: z.string().uuid("Invalid user ID"),
  }),
  body: z.object({
    amount: z.number().positive("Adjustment amount must be positive"),
    type: z.enum(["credit", "debit"]),
    category: z.enum(["trip_earning", "withdrawal", "bonus", "refund"]).default("bonus"),
    description: z.string().trim().min(1, "Description is required"),
  }),
});

export const getWithdrawalsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z.enum(["pending", "approved", "rejected", "paid"]).optional(),
  }),
});

export const reviewWithdrawalSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid withdrawal request ID"),
  }),
  body: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("approved"),
      bankReference: z
        .string()
        .trim()
        .max(120, "Bank reference must not exceed 120 characters")
        .optional(),
      transactionId: z
        .string()
        .trim()
        .max(120, "Transaction ID must not exceed 120 characters")
        .optional(),
      rejectionReason: z.string().trim().max(500).optional(),
    }),
    z.object({
      status: z.literal("paid"),
      bankReference: z
        .string()
        .trim()
        .max(120, "Bank reference must not exceed 120 characters")
        .optional(),
      transactionId: z
        .string()
        .trim()
        .max(120, "Transaction ID must not exceed 120 characters")
        .optional(),
      rejectionReason: z.string().trim().max(500).optional(),
    }),
    z.object({
      status: z.literal("rejected"),
      bankReference: z.string().trim().max(120).optional(),
      transactionId: z.string().trim().max(120).optional(),
      rejectionReason: z
        .string()
        .trim()
        .min(1, "Rejection reason is required when rejecting")
        .max(500, "Rejection reason must not exceed 500 characters"),
    }),
  ]),
});

export const getPaymentsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z.string().trim().optional(),
    method: z.string().trim().optional(),
    search: z.string().trim().optional(),
  }),
});

export const syncPaymentSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid payment ID"),
  }),
});

export const getDisputesQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z.enum(["open", "investigating", "resolved", "rejected"]).optional(),
    complainant: z.enum(["driver", "customer"]).optional(),
  }),
});

export const updateDisputeSchema = z.object({
  params: z.object({
    id: z.string().uuid("Invalid dispute ID"),
  }),
  body: z.object({
    status: z.enum(["open", "investigating", "resolved", "rejected"]),
    resolutionNotes: z.string().trim().optional(),
  }),
});

export const sendNotificationSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1, "Title is required"),
    body: z.string().trim().min(1, "Notification body is required"),
    targetUserId: z.string().uuid().optional(),
    role: z.enum(["customer", "driver", "fleet_owner", "admin", "company"]).optional(),
    metadata: z.record(z.string(), z.any()).optional(),
  }),
});

export const updateSettingsSchema = z.object({
  body: z.record(z.string(), z.any()).refine((data) => Object.keys(data).length > 0, {
    message: "Settings payload cannot be empty",
  }),
});

export const getMatchLogsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    requestId: z.string().uuid().optional(),
    driverUserId: z.string().uuid().optional(),
  }),
});

export const getAuditLogsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    adminUserId: z.string().uuid().optional(),
    action: z.string().trim().optional(),
    search: z.string().trim().optional(),
  }),
});

export const getExportsQuerySchema = z.object({
  params: z.object({
    entity: z.enum(["users", "drivers", "transactions", "trips", "requests"]),
  }),
  query: z.object({
    format: z.enum(["csv", "json"]).default("csv"),
  }),
});
