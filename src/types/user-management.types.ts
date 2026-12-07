import type { UserRole } from "./user.types";

export interface UserAddressPayload {
  label: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  country: string;
  postalCode: string | null;
  latitude: number;
  longitude: number;
}

export interface UserProfilePayload {
  fullName: string;
  email: string | null;
  preferredLanguage?: string | null;
}

export interface UpdateUserMeInput {
  profile?: Partial<UserProfilePayload>;
  address?: Partial<UserAddressPayload> | null;
  notificationsEnabled?: boolean;
}

export interface UpdateProfilePictureInput {
  profileImageUrl: string;
}

export interface UserProfilePictureView {
  profileImageUrl: string | null;
}

export interface UserAddressView extends UserAddressPayload {
  id: string;
}

export interface UserMeView {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  profileImageUrl: string | null;
  role: UserRole;
  status: string;
  preferredLanguage: string | null;
  notificationsEnabled: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  address: UserAddressView | null;
}
