import { tokenTypes } from "../config/token";

export type TokenType = (typeof tokenTypes)[keyof typeof tokenTypes];

export interface AuthTokenRecord {
  id: string;
  token: string;
  userId: string;
  type: TokenType;
  expiresAt: Date;
  blacklisted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface TokenMetadata {
  id: string;
  type: TokenType;
  blacklisted: boolean;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TokenWithMetadata {
  token: string;
  expires: Date;
  metadata: TokenMetadata;
}

export interface GenerateAuthTokensResult {
  access: TokenWithMetadata;
  refresh: TokenWithMetadata;
}

export interface AuthTokenDelegate {
  create: (args: any) => Promise<AuthTokenRecord>;
  findFirst: (args: any) => Promise<AuthTokenRecord | null>;
  updateMany: (args: any) => Promise<{ count: number }>;
  deleteMany: (args: any) => Promise<{ count: number }>;
}
