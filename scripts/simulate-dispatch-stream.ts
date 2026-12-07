import { io, Socket } from "socket.io-client";
import bcrypt from "bcrypt";
import crypto from "crypto";
import dayjs from "dayjs";
import prisma from "../src/config/prisma";
import { generateToken, saveToken } from "../src/services/token.service";
import { tokenTypes } from "../src/config/token";
import { createShipment } from "../src/services/shipment.service";
import { matchingService } from "../src/modules/driver-matching-engine/services/matching.service";

const SERVER_URL = process.env.SERVER_URL || "http://localhost:5000";
const UPDATE_INTERVAL_MS = 2500;

const DRIVER_PROFILES = [
  { name: "Dawit Haile", phone: "+251911100001", baseLat: 9.0054, baseLng: 38.7891, area: "Bole Medhanialem" },
  { name: "Yonas Bekele", phone: "+251911100002", baseLat: 9.0227, baseLng: 38.7468, area: "Piassa / Arat Kilo" },
  { name: "Almaz Tadesse", phone: "+251911100003", baseLat: 9.0145, baseLng: 38.7667, area: "Kazanchis" },
  { name: "Kassahun Girma", phone: "+251911100004", baseLat: 9.0199, baseLng: 38.8021, area: "Megenagna" },
  { name: "Tigist Alemu", phone: "+251911100005", baseLat: 8.9806, baseLng: 38.7578, area: "Gotera / Saris" },
];

async function getOrCreateAdminToken(): Promise<{ token: string; user: any }> {
  let admin = await prisma.user.findFirst({
    where: { role: { in: ["admin", "super_admin"] }, deletedAt: null },
  });

  if (!admin) {
    const passwordHash = await bcrypt.hash("AdminPass123!", 10);
    admin = await prisma.user.create({
      data: {
        id: crypto.randomUUID(),
        fullName: "System Dispatch Admin",
        phone: "+251900000001",
        email: "admin@yenechinet.com",
        role: "admin",
        passwordHash,
        status: "verified",
      },
    });
  }

  const expires = dayjs().add(2, "hour").toDate();
  const token = generateToken(admin.id, tokenTypes.ACCESS, expires);
  await saveToken(token, admin.id, expires, tokenTypes.ACCESS);

  return { token, user: admin };
}

async function getOrCreateDriver(profile: (typeof DRIVER_PROFILES)[0]) {
  const passwordHash = await bcrypt.hash("1234", 10);

  const user = await prisma.user.upsert({
    where: { phone: profile.phone },
    update: {
      fullName: profile.name,
      role: "driver",
      status: "verified",
    },
    create: {
      id: crypto.randomUUID(),
      fullName: profile.name,
      phone: profile.phone,
      role: "driver",
      passwordHash,
      status: "verified",
    },
  });

  await prisma.driverProfile.upsert({
    where: { userId: user.id },
    update: {
      approvalStatus: "verified",
      onlineStatus: true,
      isEligibleForMatching: true,
      licenseNumber: `DL-ETH-${profile.phone.slice(-4)}`,
    },
    create: {
      userId: user.id,
      approvalStatus: "verified",
      onlineStatus: true,
      isEligibleForMatching: true,
      licenseNumber: `DL-ETH-${profile.phone.slice(-4)}`,
    },
  });

  const expires = dayjs().add(2, "hour").toDate();
  const token = generateToken(user.id, tokenTypes.ACCESS, expires);
  await saveToken(token, user.id, expires, tokenTypes.ACCESS);

  return { user, token, profile };
}

async function startSimulation() {
  console.log("\n=======================================================");
  console.log("🚚 YENE-CHINET LIVE DISPATCH & FLEET STREAM SIMULATOR");
  console.log("=======================================================\n");

  const { token: adminToken, user: admin } = await getOrCreateAdminToken();
  console.log(`🔑 Admin Token generated for ${admin.fullName} (${admin.role})`);

  console.log(`📡 Connecting Admin Dashboard listener to ${SERVER_URL}/admin-ws...`);

  const adminSocket: Socket = io(`${SERVER_URL}/admin-ws`, {
    auth: { token: adminToken },
    transports: ["websocket"],
  });

  adminSocket.on("connect", () => {
    console.log("✅ [ADMIN-WS] Connected successfully to /admin-ws Live Stream!");
  });

  adminSocket.on("connected", (data) => {
    console.log("💬 [ADMIN-WS Server Welcome]:", data.message);
  });

  adminSocket.on("fleet_update", (data) => {
    const time = new Date(data.timestamp).toLocaleTimeString();
    console.log(
      `📍 [ADMIN-WS Fleet Telemetry ${time}] Driver ${data.driverUserId.slice(0, 8)}... | Pos: (${data.lat.toFixed(5)}, ${data.lng.toFixed(5)}) | Spd: ${data.speed ?? 25} km/h`
    );
  });

  adminSocket.on("dispatch_event", (envelope) => {
    const time = new Date(envelope.timestamp).toLocaleTimeString();
    console.log(
      `\n⚡ [ADMIN-WS DISPATCH EVENT ${time}] Event: ${envelope.event}`
    );
    console.log(JSON.stringify(envelope.payload, null, 2));
  });

  adminSocket.on("connect_error", (err) => {
    console.error("❌ [ADMIN-WS Error]:", err.message);
  });

  console.log("\n🚗 Initializing 5 Live Simulated Drivers...");
  const driverInstances = await Promise.all(DRIVER_PROFILES.map(getOrCreateDriver));

  const driverSockets: Socket[] = [];

  for (const driverData of driverInstances) {
    const { user, token, profile } = driverData;
    const socket = io(SERVER_URL, {
      auth: { token },
      transports: ["websocket"],
    });

    let currentLat = profile.baseLat;
    let currentLng = profile.baseLng;

    socket.on("connect", () => {
      console.log(`  ✓ [${profile.name}] Connected (${profile.area})`);
      socket.emit("join", `driver:${user.id}`);
      socket.emit("driver:status", { online: true });
    });

    socket.on("offer:new", (offer) => {
      console.log(`\n🎯 [${profile.name}] RECEIVED MATCHING OFFER!`);
      console.log(JSON.stringify(offer, null, 2));
    });

    setInterval(() => {
      if (socket.connected) {
        currentLat += (Math.random() - 0.5) * 0.0008;
        currentLng += (Math.random() - 0.5) * 0.0008;
        const speed = Math.floor(20 + Math.random() * 35);
        const heading = Math.floor(Math.random() * 360);

        socket.emit("gps:update", {
          lat: currentLat,
          lng: currentLng,
          speed,
          heading,
          ts: Date.now(),
        });
      }
    }, UPDATE_INTERVAL_MS);

    driverSockets.push(socket);
  }

  console.log("\n-------------------------------------------------------");
  console.log(`✨ Live Stream is ACTIVE. Broadcasts every ${UPDATE_INTERVAL_MS / 1000}s.`);
  console.log("Press Ctrl+C to terminate simulation.");
  console.log("-------------------------------------------------------\n");
}

startSimulation().catch(console.error);
