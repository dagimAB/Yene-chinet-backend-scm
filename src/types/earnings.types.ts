export interface WalletView {
  id: string;
  userId: string;
  balance: number;
  availableBalance: number;
  pendingWithdrawalTotal: number;
  currency: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface EarningsSummary {
  balance: number;
  availableBalance: number;
  pendingWithdrawalTotal: number;
  todayEarnings: number;
  weekEarnings: number;
  monthEarnings: number;
  activeTrips: number;
  scheduledTrips: number;
  completedTrips: number;
  todayCompletedTrips: number;
  totalTrips: number;
  onlineRequests: number;
}

export interface TransactionView {
  id: string;
  amount: number;
  type: "credit" | "debit";
  category: "trip_earning" | "withdrawal" | "bonus" | "refund";
  description: string | null;
  tripId: string | null;
  reference: string | null;
  createdAt: Date;
}

export interface TransactionListResponse {
  transactions: TransactionView[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface TransactionListQuery {
  page?: number;
  limit?: number;
  type?: "credit" | "debit";
}

export type WithdrawalStatus = "pending" | "approved" | "rejected" | "paid";

export interface WithdrawalView {
  id: string;
  amount: number;
  status: WithdrawalStatus;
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
}

export interface WithdrawResult {
  withdrawal: WithdrawalView;
  availableBalance: number;
  pendingWithdrawalTotal: number;
}

export interface WithdrawListQuery {
  page?: number;
  limit?: number;
}

export interface WithdrawListResponse {
  withdrawals: WithdrawalView[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}
