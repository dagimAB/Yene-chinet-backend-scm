import { io, Socket } from 'socket.io-client';
import prisma from '../src/config/prisma';

const SERVER_URL = 'http://localhost:5000';
const UPDATE_INTERVAL_MS = 5000;
const SIMULATION_DURATION_MS = 15 * 60 * 1000;

async function simulate() {
  const drivers = await prisma.user.findMany({
    where: {
      role: 'driver',
      phone: { startsWith: '+2519120000' }
    },
    take: 10
  });

  if (drivers.length === 0) {
    console.error('No drivers found. Run seed script first.');
    return;
  }

  console.log(`\n--- Starting Simulation for ${drivers.length} Drivers ---`);

  const sockets: Socket[] = [];

  for (const driver of drivers) {
    const socket = io(SERVER_URL, { transports: ['websocket'] });

    socket.on('connect', () => {
      console.log(`[${driver.fullName}] Connected to socket server.`);
      socket.emit('join', `driver:${driver.id}`);
    });

    socket.on('offer:new', (payload) => {
      console.log(`\n!!! [${driver.fullName}] NEW MATCHING OFFER RECEIVED !!!`);
      console.log(JSON.stringify(payload, null, 2));
    });

    socket.on('connect_error', (err) => {
      console.error(`[${driver.fullName}] Connection error:`, err.message);
    });

    sockets.push(socket);

    let lat = 8.9806;
    let lng = 38.7578;

    setInterval(() => {
      if (socket.connected) {
        lat += (Math.random() - 0.5) * 0.0005;
        lng += (Math.random() - 0.5) * 0.0005;

        socket.emit('gps:update', {
          driverUserId: driver.id,
          lat,
          lng,
          ts: Date.now(),
        });
        // Console log removed to avoid flooding, but connection log confirms it's alive.
      }
    }, UPDATE_INTERVAL_MS);
  }

  console.log(`\nSimulation active. Drivers are now sending GPS every ${UPDATE_INTERVAL_MS/1000}s.`);
  console.log(`Waiting for matching offers... (Press Ctrl+C to exit)\n`);

  setTimeout(() => {
    sockets.forEach(s => s.disconnect());
    process.exit(0);
  }, SIMULATION_DURATION_MS);
}

simulate().catch(console.error);
