import prisma from "../config/prisma";
import logger from "../config/logger";

export const registerToken = async (
  userId: string,
  token: string,
  deviceType: string,
): Promise<void> => {
  // upsert is atomic thanks to the @unique constraint on token.
  await prisma.fcmToken.upsert({
    where: { token },
    update: { userId, deviceType },
    create: { userId, token, deviceType },
  });
};

export const removeToken = async (
  token: string,
  userId?: string,
): Promise<void> => {
  await prisma.fcmToken.deleteMany({
    where: { token, ...(userId ? { userId } : {}) },
  });
};

export const getTokensByUser = async (
  userId: string,
): Promise<string[]> => {
  const tokens = await prisma.fcmToken.findMany({
    where: { userId },
    select: { token: true },
  });
  return tokens.map((t: { token: string }) => t.token);
};
