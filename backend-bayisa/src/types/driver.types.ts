import type { UserRole } from "./user.types";

export interface RegisterDriverInput {
  nationalIdNumber?: string | null;
  licenseNumber: string;
  organizationId?: string | null;
  activeVehicleId?: string | null;
  documents: DriverDocumentsInput;
}

export interface UpdateDriverInput {
  nationalIdNumber?: string | null;
  licenseNumber?: string | null;
  organizationId?: string | null;
  activeVehicleId?: string | null;
  preferredLanguage?: string | null;
  documents?: Partial<DriverDocumentsInput>;
}

export interface UpdateDriverStatusInput {
  onlineStatus: boolean;
  activeVehicleId?: string | null;
}

export interface DriverDocumentsInput {
  nationalIdFrontUrl: string;
  nationalIdBackUrl: string;
  licenseFrontUrl: string;
  licenseBackUrl: string;
}

export interface DriverDocumentView {
  type: "national_id" | "driver_license";
  side: "front" | "back";
  fileUrl: string;
  status: string;
  rejectionReason: string | null;
}

export interface DriverProfileView {
  userId: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: UserRole;
  organizationId: string | null;
  nationalIdNumber: string | null;
  licenseNumber: string | null;
  approvalStatus: string;
  onlineStatus: boolean;
  activeVehicleId: string | null;
  ratingAvg: number;
  ratingCount: number;
  completedTrips: number;
  preferredLanguage: string | null;
  profileImageUrl: string | null;
  documents: DriverDocumentView[];
  createdAt: Date;
  updatedAt: Date;
}
