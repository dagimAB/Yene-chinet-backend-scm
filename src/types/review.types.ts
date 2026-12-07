export interface CreateReviewInput {
  tripId: string;
  rating: number;
  reviewText?: string | null;
}

export interface ReviewView {
  id: string;
  tripId: string;
  reviewerUserId: string;
  reviewedUserId: string;
  rating: number;
  reviewText: string | null;
  createdAt: Date;
}

export interface ReviewSummary {
  ratingAvg: number;
  ratingCount: number;
  distribution: Record<number, number>;
}
