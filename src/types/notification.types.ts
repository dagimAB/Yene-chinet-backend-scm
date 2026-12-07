export interface NotificationItemView {
  id: string;
  title: string;
  body: string;
  type: "job_offer" | "status_update" | "payment" | "system";
  isRead: boolean;
  shipmentId: string | null;
  tripId: string | null;
  offerId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export interface NotificationListResponse {
  notifications: NotificationItemView[];
  total: number;
  unreadCount: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface NotificationListQuery {
  page?: number;
  limit?: number;
}

export interface UnreadCountResponse {
  count: number;
}
