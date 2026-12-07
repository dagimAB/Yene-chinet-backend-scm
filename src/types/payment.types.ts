export interface InitPaymentInput {
  tripId?: string;
  freightRequestId: string;
  amount: number;
  currency?: string;
}

export interface InitPaymentResult {
  checkoutUrl: string;
  txRef: string;
  paymentId: string;
}

export interface PaymentView {
  id: string;
  tripId: string | null;
  freightRequestId: string | null;
  payerUserId: string;
  payeeUserId: string;
  method: string;
  amount: number;
  status: string;
  chapaTxRef: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WithdrawInput {
  amount: number;
  method: string;
  accountNumber?: string;
  accountHolder?: string;
  bankName?: string;
}
