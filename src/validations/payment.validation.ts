import { z } from "zod";

const MAX_PAYMENT_AMOUNT = 1_000_000;
const MIN_WITHDRAWAL_AMOUNT = 10;

export const initPaymentSchema = z.object({
  body: z.object({
    freightRequestId: z.string().uuid("Invalid freight request ID"),
    amount: z
      .number()
      .positive("Amount must be positive")
      .max(MAX_PAYMENT_AMOUNT, `Amount must not exceed ${MAX_PAYMENT_AMOUNT}`)
      .multipleOf(0.01, "Amount can have at most 2 decimal places"),
    currency: z.string().length(3).optional().default("ETB"),
  }),
});

export const verifyPaymentSchema = z.object({
  query: z.object({
    tx_ref: z.string().min(1, "Transaction reference is required"),
  }),
});

export const getWithdrawalsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
  }),
});

export const withdrawSchema = z.object({
  body: z.preprocess(
    (val: any) => {
      if (val && typeof val === "object") {
        const copy = { ...val };
        if (!copy.method && copy.payoutMethod) {
          copy.method = copy.payoutMethod;
        }
        if (!copy.accountHolder && copy.accountName) {
          copy.accountHolder = copy.accountName;
        }
        return copy;
      }
      return val;
    },
    z.object({
      amount: z
        .number()
        .positive("Amount must be positive")
        .min(MIN_WITHDRAWAL_AMOUNT, `Minimum withdrawal amount is ${MIN_WITHDRAWAL_AMOUNT}`)
        .max(MAX_PAYMENT_AMOUNT, `Amount must not exceed ${MAX_PAYMENT_AMOUNT}`)
        .multipleOf(0.01, "Amount can have at most 2 decimal places"),
      method: z.enum(["bank_transfer", "mobile_money"], {
        error: "Method must be bank_transfer or mobile_money",
      }),
      payoutMethod: z.enum(["bank_transfer", "mobile_money"]).optional(),
      accountNumber: z.string().trim().max(50).optional(),
      accountHolder: z.string().trim().max(120).optional(),
      accountName: z.string().trim().max(120).optional(),
      bankName: z.string().trim().max(100).optional(),
      phone: z.string().trim().max(20).optional(),
    }).superRefine((val, ctx) => {
      if (val.method === "bank_transfer") {
        if (!val.accountNumber) {
          ctx.addIssue({ code: "custom", message: "Account number is required for bank transfer", path: ["accountNumber"] });
        }
        if (!val.bankName) {
          ctx.addIssue({ code: "custom", message: "Bank name is required for bank transfer", path: ["bankName"] });
        }
      } else if (val.method === "mobile_money") {
        if (!val.phone) {
          ctx.addIssue({ code: "custom", message: "Phone number is required for mobile money", path: ["phone"] });
        }
      }
    }),
  ),
});
