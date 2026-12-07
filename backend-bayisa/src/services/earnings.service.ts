import httpStatus from "http-status";
import crypto from "crypto";
import prisma from "../config/prisma";
import type {
  EarningsSummary,
  TransactionListQuery,
  TransactionListResponse,
  TransactionView,
  WalletView,
  WithdrawListQuery,
  WithdrawListResponse,
  WithdrawResult,
  WithdrawalView,
} from "../types";
import CustomError from "../utils/customError";
import dayjs from "dayjs";

type TransactionClient = typeof prisma;

const WALLET_SELECT = {
  id: true,
  userId: true,
  balance: true,
  currency: true,
  createdAt: true,
  updatedAt: true,
} as const;

const TRANSACTION_SELECT = {
  id: true,
  amount: true,
  type: true,
  category: true,
  description: true,
  tripId: true,
  reference: true,
  createdAt: true,
} as const;

const WITHDRAWAL_SELECT = {
  id: true,
  amount: true,
  status: true,
  method: true,
  bankName: true,
  accountNumber: true,
  accountHolder: true,
  phone: true,
  bankDetails: true,
  bankReference: true,
  transactionId: true,
  rejectionReason: true,
  processedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type WalletSelect = {
  id: string;
  userId: string;
  balance: number;
  currency: string;
  createdAt: Date;
  updatedAt: Date;
};

type TransactionSelect = {
  id: string;
  amount: number;
  type: string;
  category: string;
  description: string | null;
  tripId: string | null;
  reference: string | null;
  createdAt: Date;
};

type WithdrawalSelect = {
  id: string;
  amount: number;
  status: string;
  method: string | null;
  bankName: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
  phone: string | null;
  bankDetails: string | null;
  bankReference: string | null;
  transactionId: string | null;
  rejectionReason: string | null;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const toWalletView = (wallet: WalletSelect, pendingWithdrawalTotal = 0): WalletView => ({
  id: wallet.id,
  userId: wallet.userId,
  balance: wallet.balance,
  availableBalance: wallet.balance - pendingWithdrawalTotal,
  pendingWithdrawalTotal,
  currency: wallet.currency,
  createdAt: wallet.createdAt,
  updatedAt: wallet.updatedAt,
});

const toTransactionView = (tx: TransactionSelect): TransactionView => ({
  id: tx.id,
  amount: tx.amount,
  type: tx.type as "credit" | "debit",
  category: tx.category as "trip_earning" | "withdrawal" | "bonus" | "refund",
  description: tx.description,
  tripId: tx.tripId,
  reference: tx.reference,
  createdAt: tx.createdAt,
});

const toWithdrawalView = (w: WithdrawalSelect): WithdrawalView => ({
  id: w.id,
  amount: w.amount,
  status: w.status as WithdrawalView["status"],
  method: w.method,
  bankName: w.bankName,
  accountNumber: w.accountNumber,
  accountHolder: w.accountHolder,
  phone: w.phone,
  bankDetails: w.bankDetails,
  bankReference: w.bankReference,
  transactionId: w.transactionId,
  rejectionReason: w.rejectionReason,
  processedAt: w.processedAt,
  createdAt: w.createdAt,
  updatedAt: w.updatedAt,
});

const getPendingWithdrawalTotal = async (
  userId: string,
): Promise<number> => {
  const pending = await prisma.withdrawalRequest.aggregate({
    where: { driverId: userId, status: "pending" },
    _sum: { amount: true },
  });
  return pending._sum.amount || 0;
};

const getWalletOrCreate = async (
  userId: string,
): Promise<WalletSelect> => {
  let wallet = await prisma.walletAccount.findUnique({
    where: { userId },
    select: WALLET_SELECT,
  });

  if (!wallet) {
    wallet = await prisma.walletAccount.create({
      data: {
        userId,
        balance: 0,
        currency: "ETB",
      },
      select: WALLET_SELECT,
    });
  }

  return wallet;
};

const getWalletOrThrow = async (userId: string): Promise<WalletSelect> => {
  return getWalletOrCreate(userId);
};

const getCompletedTripsByDriver = async (driverUserId: string) => {
  return prisma.trip.findMany({
    where: { assignedDriverUserId: driverUserId, status: "delivered" },
    select: {
      id: true,
      completedAt: true,
      freightRequest: {
        select: { estimatedPrice: true },
      },
    },
  });
};

const getActiveTripCount = async (driverUserId: string) => {
  return prisma.trip.count({
    where: {
      assignedDriverUserId: driverUserId,
      status: { notIn: ["delivered", "cancelled", "scheduled"] },
    },
  });
};

const getScheduledTripCount = async (driverUserId: string) => {
  return prisma.trip.count({
    where: {
      assignedDriverUserId: driverUserId,
      status: "scheduled",
    },
  });
};

const getTotalTripCount = async (driverUserId: string) => {
  return prisma.trip.count({
    where: { assignedDriverUserId: driverUserId },
  });
};

const getOfferStats = async (driverUserId: string) => {
  const monthStart = dayjs().startOf("month").toDate();
  const onlineRequests = await prisma.driverOffer.count({
    where: {
      driverUserId,
      status: { not: "candidate" },
      createdAt: { gte: monthStart },
    },
  });
  return { onlineRequests };
};

export const getEarningsSummary = async (
  userId: string,
): Promise<EarningsSummary> => {
  const wallet = await getWalletOrCreate(userId);

  const [completedTrips, activeTrips, scheduledTrips, totalTrips, offerStats, pendingWithdrawalTotal] = await Promise.all([
    getCompletedTripsByDriver(userId),
    getActiveTripCount(userId),
    getScheduledTripCount(userId),
    getTotalTripCount(userId),
    getOfferStats(userId),
    getPendingWithdrawalTotal(userId),
  ]);

  const now = dayjs();
  const todayStart = now.startOf("day").toDate();
  const weekStart = now.startOf("week").toDate();
  const monthStart = now.startOf("month").toDate();

  const todayCompletedTrips = completedTrips
    .filter((t: { completedAt: Date | null; freightRequest: { estimatedPrice: number | null } | null }) => 
t.completedAt !== null && t.completedAt >= todayStart).length;

  const todayEarnings = completedTrips
    .filter((t: { completedAt: Date | null; freightRequest: { estimatedPrice: number | null } | null }) => t.completedAt !== null && t.completedAt >= todayStart)
    .reduce((sum: number, t: { freightRequest: { estimatedPrice: number | null } | null }) => sum + (t.freightRequest?.estimatedPrice ?? 0), 0);

  const weekEarnings = completedTrips
    .filter((t: { completedAt: Date | null; freightRequest: { estimatedPrice: number | null } | null }) => t.completedAt !== null && t.completedAt >= weekStart)
    .reduce((sum: number, t: { freightRequest: { estimatedPrice: number | null } | null }) => sum + (t.freightRequest?.estimatedPrice ?? 0), 0);

  const monthEarnings = completedTrips
    .filter((t: { completedAt: Date | null; freightRequest: { estimatedPrice: number | null } | null }) => t.completedAt !== null && t.completedAt >= monthStart)
    .reduce((sum: number, t: { freightRequest: { estimatedPrice: number | null } | null }) => sum + (t.freightRequest?.estimatedPrice ?? 0), 0);

  return {
    balance: wallet.balance,
    availableBalance: wallet.balance - pendingWithdrawalTotal,
    pendingWithdrawalTotal,
    todayEarnings,
    weekEarnings,
    monthEarnings,
    activeTrips,
    scheduledTrips,
    completedTrips: completedTrips.length,
    todayCompletedTrips,
    totalTrips,
    onlineRequests: offerStats.onlineRequests,
  };
};

export const getWallet = async (userId: string): Promise<WalletView> => {
  const [wallet, pendingWithdrawalTotal] = await Promise.all([
    getWalletOrCreate(userId),
    getPendingWithdrawalTotal(userId),
  ]);
  return toWalletView(wallet, pendingWithdrawalTotal);
};

export const getTransactions = async (
  userId: string,
  query: TransactionListQuery,
): Promise<TransactionListResponse> => {
  const wallet = await getWalletOrThrow(userId);

  const page = Math.max(query.page ?? 1, 1);
  const limit = Math.min(Math.max(query.limit ?? 20, 1), 100);
  const skip = (page - 1) * limit;

  const where: { walletId: string; type?: string } = { walletId: wallet.id };

  if (query.type) {
    where.type = query.type;
  }

  const [transactions, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      select: TRANSACTION_SELECT,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.transaction.count({ where }),
  ]);

  return {
    transactions: transactions.map(toTransactionView),
    total,
    page,
    limit,
    hasMore: skip + limit < total,
  };
};

export const getWithdrawals = async (
  userId: string,
  query: WithdrawListQuery,
): Promise<WithdrawListResponse> => {
  const page = Math.max(query.page ?? 1, 1);
  const limit = Math.min(Math.max(query.limit ?? 20, 1), 100);
  const skip = (page - 1) * limit;

  const where = { driverId: userId };

  const [withdrawals, total] = await Promise.all([
    prisma.withdrawalRequest.findMany({
      where,
      select: WITHDRAWAL_SELECT,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.withdrawalRequest.count({ where }),
  ]);

  return {
    withdrawals: withdrawals.map(toWithdrawalView),
    total,
    page,
    limit,
    hasMore: skip + limit < total,
  };
};

export const withdraw = async (
  userId: string,
  input: {
    amount: number;
    method: string;
    accountNumber?: string;
    accountHolder?: string;
    bankName?: string;
    phone?: string;
  },
): Promise<WithdrawResult> => {
  if (input.amount <= 0) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Withdrawal amount must be positive");
  }

  const driverProfile = await prisma.driverProfile.findUnique({
    where: { userId },
    select: { approvalStatus: true }
  });

  if (driverProfile?.approvalStatus !== "verified") {
    throw new CustomError(httpStatus.FORBIDDEN, "Your account must be verified to withdraw funds");
  }

  const result = await prisma.$transaction(async (tx: TransactionClient) => {
    // Serialize concurrent submissions per driver so the pending-amount hold
    // cannot over-reserve the wallet (advisory lock, released at txn end).
    await tx.$executeRawUnsafe(
      `SELECT pg_advisory_xact_lock(hashtext($1))`,
      userId,
    );

    let wallet = await tx.walletAccount.findUnique({
      where: { userId },
      select: { id: true, balance: true, currency: true },
    });

    if (!wallet) {
      wallet = await tx.walletAccount.create({
        data: {
          userId,
          balance: 0,
          currency: "ETB",
        },
        select: { id: true, balance: true, currency: true },
      });
    }

    const pendingWithdrawals = await tx.withdrawalRequest.aggregate({
      where: { driverId: userId, status: "pending" },
      _sum: { amount: true },
    });

    const pendingTotal = pendingWithdrawals._sum.amount || 0;
    const availableBalance = wallet.balance - pendingTotal;

    if (availableBalance < input.amount) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `Insufficient available wallet balance. Available: ${availableBalance.toFixed(2)} ETB, Requested: ${input.amount.toFixed(2)} ETB`,
      );
    }

    const holder = input.accountHolder || "";
    const withdrawal = await tx.withdrawalRequest.create({
      data: {
        driverId: userId,
        amount: input.amount,
        status: "pending",
        method: input.method,
        bankName: input.bankName,
        accountNumber: input.accountNumber,
        accountHolder: holder || undefined,
        phone: input.phone,
        bankDetails: input.accountNumber
          ? `${input.bankName ?? ""} - ${input.accountNumber} - ${holder}`
          : input.phone
            ? input.phone
            : undefined,
      },
      select: WITHDRAWAL_SELECT,
    });

    return { withdrawal, newPendingTotal: pendingTotal + input.amount, walletBalance: wallet.balance };
  });

  return {
    withdrawal: toWithdrawalView(result.withdrawal),
    availableBalance: result.walletBalance - result.newPendingTotal,
    pendingWithdrawalTotal: result.newPendingTotal,
  };
};
