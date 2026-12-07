declare module "@prisma/client" {
  // Fallback shim for TS environments where Prisma types are not picked up by ts-node.
  // Prisma Client is generated at runtime by `npx prisma generate`.
  export class PrismaClient {
    constructor(...args: any[]);
    [key: string]: any;
  }

  export const Prisma: any;

  export const VehicleType: {
    PICKUP: "PICKUP";
    MINI_TRUCK: "MINI_TRUCK";
    MEDIUM_TRUCK: "MEDIUM_TRUCK";
    HEAVY_TRUCK: "HEAVY_TRUCK";
  };
  export type VehicleType = (typeof VehicleType)[keyof typeof VehicleType];

  export const VehicleStatus: {
    active: "active";
    inactive: "inactive";
    maintenance: "maintenance";
    retired: "retired";
  };
  export type VehicleStatus = (typeof VehicleStatus)[keyof typeof VehicleStatus];
}
