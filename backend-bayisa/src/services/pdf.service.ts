import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";

import prisma from "../config/prisma";
import config from "../config/config";
import logger from "../config/logger";
import s3Service from "./storage/s3.service";
import type { ShipmentView } from "../types";

interface ContractPdfCreateData {
  freightRequestId: string;
  url: string;
  bucket: string;
  key: string;
  size: number;
  contentType: string;
}

const VEHICLE_LABELS: Record<string, string> = {
  PICKUP: "Pick-up",
  MINI_TRUCK: "Van",
  VAN: "Van",
  MEDIUM_TRUCK: "Isuzu",
  ISUZU: "Isuzu",
  HEAVY_TRUCK: "Sino Truck",
  SINO_TRUCK: "Sino Truck",
};

/** Maps legacy enum codes and category codes to a human-readable vehicle label. */
const vehicleLabel = (value: string | null | undefined): string | null => {
  if (!value) return null;
  return VEHICLE_LABELS[value.trim().toUpperCase()] ?? value;
};

/** Format a Date to a human-readable string in a given timezone (default Africa/Addis_Ababa). */
const formatInTz = (
  dt: Date | null | undefined,
  timeZone = "Africa/Addis_Ababa",
): string | null => {
  if (!dt) return null;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(dt));
  } catch {
    // Fallback: server locale if Intl timezone is not supported
    return new Date(dt).toLocaleString();
  }
};

const fileToDataUrl = (filePath: string, mimeType: string): string | null => {
  if (!fs.existsSync(filePath)) return null;
  const data = fs.readFileSync(filePath).toString("base64");
  return `data:${mimeType};base64,${data}`;
};



const escapeHtml = (value: string): string =>
  value
    .split("&")
    .join("&amp;")
    .split("<")
    .join("&lt;")
    .split(">")
    .join("&gt;")
    .split('"')
    .join("&quot;")
    .split("'")
    .join("&#39;");

const valueOrPlaceholder = (
  value: string | number | null | undefined,
): string =>
  value === null || value === undefined || value === ""
    ? "-"
    : escapeHtml(String(value));

const cleanAddress = (...parts: Array<string | null | undefined>): string =>
  parts
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(", ");

const getChromiumExecutablePath = (): string | undefined => {
  const configuredPath = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (configuredPath && fs.existsSync(configuredPath)) {
    return configuredPath;
  }

  const candidatePaths = [
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
  ];

  for (const candidatePath of candidatePaths) {
    if (fs.existsSync(candidatePath)) {
      return candidatePath;
    }
  }

  return undefined;
};

const buildShipmentDetailsRows = (shipment: ShipmentView): string => {
  const rows: Array<[string, string | number | null]> = [
    ["Request No", shipment.requestNo],
    ["Status", shipment.status],
    [
      "Estimated Price",
      shipment.estimatedPrice === null
        ? "N/A"
        : `${shipment.estimatedPrice} ${shipment.currency}`,
    ],
    ["Cargo Type", shipment.cargoType],
    ["Truck Type", vehicleLabel(shipment.truckType)],
    ["Delivery Urgency", shipment.deliveryUrgency],
    [
      "Pickup Schedule",
      shipment.pickupSchedule
        ? formatInTz(shipment.pickupSchedule)
        : null,
    ],
    ["Cargo Description", shipment.cargoDescription],
    ["Weight (kg)", shipment.weightKg],
    ["Volume (m3)", shipment.volumeM3],
    ["Fragile", shipment.fragile ? "Yes" : "No"],
    ["Requires Liftgate", shipment.requiresLiftgate ? "Yes" : "No"],
  ];

  return rows
    .map(
      ([label, value]) => `
        <div class="info-row">
          <div class="info-label">${escapeHtml(label)}</div>
          <div class="info-value">${valueOrPlaceholder(value)}</div>
        </div>`,
    )
    .join("");
};

const buildContractHtml = async (shipment: ShipmentView): Promise<string> => {
  const logoPath = path.resolve(process.cwd(), "public", "image", "logo.png");
  const logoSrc = fileToDataUrl(logoPath, "image/png");

  const customer = await prisma.user.findUnique({
    where: { id: shipment.customerUserId },
    select: { fullName: true, phone: true, profileImageUrl: true },
  });

  const trip = await prisma.trip.findUnique({
    where: { freightRequestId: shipment.id },
    select: {
      startedAt: true,
      pickupConfirmedAt: true,
      deliveryConfirmedAt: true,
      assignedDriver: {
        select: { fullName: true, phone: true, profileImageUrl: true },
      },
      assignedVehicle: {
        select: {
          plateNumber: true,
          vehicleType: true,
          brand: true,
          model: true,
        },
      },
    },
  });

  const driver = trip?.assignedDriver ?? null;
  const vehicle = trip?.assignedVehicle ?? null;

  const pickupAddress = cleanAddress(
    shipment.pickup.label,
    shipment.pickup.addressLine1,
    shipment.pickup.addressLine2,
    shipment.pickup.city,
    shipment.pickup.region,
    shipment.pickup.country,
    shipment.pickup.postalCode,
  );

  const destinationAddress = cleanAddress(
    shipment.destination.label,
    shipment.destination.addressLine1,
    shipment.destination.addressLine2,
    shipment.destination.city,
    shipment.destination.region,
    shipment.destination.country,
    shipment.destination.postalCode,
  );

  const driverName = driver?.fullName ?? "Pending driver assignment";
  const driverPhone = driver?.phone ?? null;
  const receiverName = customer?.fullName ?? "Receiver";
  const receiverPhone = customer?.phone ?? null;

  const fmt = (dt: Date | null | undefined): string =>
    formatInTz(dt) ?? "-";

  return `
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          @page {
            size: A4;
            margin: 0;
          }

          * {
            box-sizing: border-box;
          }

          body {
            margin: 0;
            padding: 0;
            font-family: Arial, Helvetica, sans-serif;
            color: #1f1f1f;
            background: #ffffff;
          }

          .page {
            width: 210mm;
            min-height: 297mm;
            margin: 0 auto;
            padding: 18px 18px 22px;
          }

          :root {
            --brand-red: #e53935;
            --brand-orange: #ffb300;
            --brand-blue: #0d47a1;
            --brand-dark: #123a63;
            --brand-surface: #f7f9fc;
            --brand-border: #d7deea;
          }

          .header {
            background: linear-gradient(90deg, var(--brand-dark) 0%, #1f5fa5 48%, var(--brand-red) 100%);
            color: #fff;
            border-radius: 2px;
            padding: 10px 14px 12px;
            display: flex;
            align-items: center;
            gap: 14px;
            min-height: 84px;
          }

          .logo {
            width: 112px;
            height: 58px;
            object-fit: contain;
            flex: 0 0 auto;
          }

          .header-copy {
            flex: 1;
            text-align: center;
            line-height: 1.25;
            padding-right: 110px;
          }

          .header-title {
            font-size: 18px;
            font-weight: 700;
            margin: 0 0 6px;
          }

          .header-subtitle {
            font-size: 13px;
            margin: 0;
          }

          .header-tag {
            font-size: 12px;
            margin-top: 4px;
            letter-spacing: 0.6px;
          }

          .section-title {
            font-size: 16px;
            font-weight: 700;
            margin: 14px 0 8px;
            color: #151515;
          }

          .top-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 14px;
            margin-top: 10px;
          }

          .panel {
            border: 1px solid var(--brand-border);
            background: #fff;
            padding: 10px 12px;
            min-height: 180px;
            box-shadow: 0 1px 2px rgba(13, 71, 161, 0.06);
          }

          .panel-heading {
            font-size: 15px;
            font-weight: 700;
            margin-bottom: 10px;
            text-align: center;
            border-bottom: 1px solid var(--brand-border);
            padding-bottom: 6px;
            color: var(--brand-dark);
          }

          .info-row {
            display: grid;
            grid-template-columns: 148px 1fr;
            gap: 10px;
            margin-bottom: 5px;
            font-size: 13px;
          }

          .info-label {
            font-weight: 700;
            color: var(--brand-dark);
          }

          .info-value {
            word-break: break-word;
          }

          .shipment-box {
            margin-top: 14px;
            border-top: 2px solid var(--brand-blue);
            border-bottom: 2px solid var(--brand-red);
            padding: 10px 0 12px;
          }

          .shipment-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 16px;
          }

          .digital-approval-box {
            border: 1px dashed var(--brand-border);
            background: var(--brand-surface);
            padding: 12px;
            display: flex;
            flex-direction: column;
            gap: 4px;
          }

          .digital-approval-label {
            font-size: 11px;
            font-weight: 700;
            color: var(--brand-dark);
          }

          .digital-approval-text {
            font-size: 12px;
            color: #273244;
            line-height: 1.45;
          }

          .footer-note {
            margin-top: 14px;
            text-align: center;
            font-size: 11px;
            color: #666;
          }

          /* Timeline */
          .timeline-grid {
            margin: 6px 0 10px;
            padding: 0 6px;
          }

          .timeline-item {
            display: flex;
            gap: 10px;
            align-items: flex-start;
            margin-bottom: 2px;
            position: relative;
          }

          .timeline-item::before {
            content: "";
            position: absolute;
            left: 8px;
            top: 22px;
            bottom: -4px;
            width: 2px;
            background: var(--brand-border);
          }

          .timeline-item:last-child::before {
            display: none;
          }

          .timeline-marker {
            width: 18px;
            height: 18px;
            border-radius: 50%;
            flex: 0 0 18px;
            margin-top: 2px;
            border: 2px solid var(--brand-border);
            background: #fff;
          }

          .timeline-marker.completed {
            background: #2e7d32;
            border-color: #2e7d32;
          }

          .timeline-content {
            flex: 1;
            padding-bottom: 10px;
          }

          .timeline-label {
            font-size: 13px;
            font-weight: 700;
            color: var(--brand-dark);
          }

          .timeline-value {
            font-size: 12px;
            color: #444;
          }

          /* Parties */
          .parties-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 14px;
            margin: 4px 0 10px;
          }

          .party-card {
            border: 1px solid var(--brand-border);
            background: #fff;
            padding: 10px 12px;
            box-shadow: 0 1px 2px rgba(13, 71, 161, 0.06);
          }

          .party-header {
            display: flex;
            align-items: center;
            gap: 8px;
            margin-bottom: 10px;
            border-bottom: 1px solid var(--brand-border);
            padding-bottom: 6px;
          }

          .party-icon {
            font-size: 20px;
            line-height: 1;
          }

          .party-name {
            font-size: 14px;
            font-weight: 700;
            color: var(--brand-dark);
          }
        </style>
      </head>
      <body>
        <div class="page">
          <div class="header">
            ${logoSrc ? `<img class="logo" src="${logoSrc}" alt="Company logo" />` : `<div class="logo"></div>`}
            <div class="header-copy">
              <div class="header-title">Yene-chinet</div>
              <p class="header-subtitle">Digital Shipment Contract / Customer Receipt</p>
              <div class="header-tag">Formal Contract Document</div>
            </div>
          </div>

          <div class="top-grid">
            <div class="panel">
              <div class="panel-heading">Company & Shipment Information</div>
              <div class="info-row"><div class="info-label">Company</div><div class="info-value">Yene-chinet</div></div>
              <div class="info-row"><div class="info-label">Pickup Location</div><div class="info-value">${escapeHtml(pickupAddress)}</div></div>
              <div class="info-row"><div class="info-label">Destination</div><div class="info-value">${escapeHtml(destinationAddress)}</div></div>
              <div class="info-row"><div class="info-label">Customer</div><div class="info-value">${escapeHtml(receiverName)}</div></div>
              <div class="info-row"><div class="info-label">Driver</div><div class="info-value">${escapeHtml(driverName)}</div></div>
            </div>

            <div class="panel">
              <div class="panel-heading">Contract Summary</div>
              ${buildShipmentDetailsRows(shipment)}
            </div>
          </div>

          <div class="shipment-box">
            <div class="section-title">Cargo Details</div>
            <div class="shipment-grid">
              <div>
                <div class="info-row"><div class="info-label">Request No</div><div class="info-value">${escapeHtml(shipment.requestNo)}</div></div>
                <div class="info-row"><div class="info-label">Status</div><div class="info-value">${escapeHtml(shipment.status)}</div></div>
                <div class="info-row"><div class="info-label">Estimated Price</div><div class="info-value">${shipment.estimatedPrice === null ? "N/A" : `${shipment.estimatedPrice} ${escapeHtml(shipment.currency)}`}</div></div>
                <div class="info-row"><div class="info-label">Cargo Type</div><div class="info-value">${escapeHtml(shipment.cargoType)}</div></div>
                <div class="info-row"><div class="info-label">Cargo Description</div><div class="info-value">${valueOrPlaceholder(shipment.cargoDescription)}</div></div>
              </div>
              <div>
                <div class="info-row"><div class="info-label">Weight (kg)</div><div class="info-value">${valueOrPlaceholder(shipment.weightKg)}</div></div>
                <div class="info-row"><div class="info-label">Volume (m3)</div><div class="info-value">${valueOrPlaceholder(shipment.volumeM3)}</div></div>
                <div class="info-row"><div class="info-label">Fragile</div><div class="info-value">${shipment.fragile ? "Yes" : "No"}</div></div>
                <div class="info-row"><div class="info-label">Requires Liftgate</div><div class="info-value">${shipment.requiresLiftgate ? "Yes" : "No"}</div></div>
                <div class="info-row"><div class="info-label">Pickup Schedule</div><div class="info-value">${shipment.pickupSchedule ? escapeHtml(fmt(shipment.pickupSchedule)) : "-"}</div></div>
              </div>
            </div>
          </div>

          <!-- Timeline Section -->
          <div class="section-title">Timeline</div>
          <div class="timeline-grid">
            <div class="timeline-item">
              <div class="timeline-marker completed"></div>
              <div class="timeline-content">
                <div class="timeline-label">Shipment Created</div>
                <div class="timeline-value">${escapeHtml(fmt(shipment.createdAt))}</div>
              </div>
            </div>
            ${trip?.pickupConfirmedAt ? `
            <div class="timeline-item">
              <div class="timeline-marker completed"></div>
              <div class="timeline-content">
                <div class="timeline-label">Pickup Confirmed</div>
                <div class="timeline-value">${escapeHtml(fmt(trip.pickupConfirmedAt))}</div>
              </div>
            </div>` : ""}
            ${trip?.deliveryConfirmedAt ? `
            <div class="timeline-item">
              <div class="timeline-marker completed"></div>
              <div class="timeline-content">
                <div class="timeline-label">Delivery Confirmed</div>
                <div class="timeline-value">${escapeHtml(fmt(trip.deliveryConfirmedAt))}</div>
              </div>
            </div>` : ""}
            ${shipment.customerConfirmedAt ? `
            <div class="timeline-item">
              <div class="timeline-marker completed"></div>
              <div class="timeline-content">
                <div class="timeline-label">Customer Confirmed Receipt</div>
                <div class="timeline-value">${escapeHtml(fmt(shipment.customerConfirmedAt))}</div>
              </div>
            </div>` : ""}
          </div>

          <!-- Driver & Customer Details -->
          <div class="section-title">Parties</div>
          <div class="parties-grid">
            <div class="party-card">
              <div class="party-header">
                <div class="party-icon">&#128666;</div>
                <div class="party-name">${escapeHtml(driverName)}</div>
              </div>
              <div class="info-row"><div class="info-label">Phone</div><div class="info-value">${valueOrPlaceholder(driverPhone)}</div></div>
              <div class="info-row"><div class="info-label">Vehicle Plate</div><div class="info-value">${valueOrPlaceholder(vehicle?.plateNumber)}</div></div>
              <div class="info-row"><div class="info-label">Vehicle Type</div><div class="info-value">${valueOrPlaceholder(vehicleLabel(vehicle?.vehicleType))}</div></div>
              <div class="info-row"><div class="info-label">Brand / Model</div><div class="info-value">${vehicle?.brand ? `${escapeHtml(vehicle.brand)}${vehicle.model ? ` / ${escapeHtml(vehicle.model)}` : ""}` : "-"}</div></div>
              <div class="digital-approval-box">
                <div class="digital-approval-label">Digital approval</div>
                <div class="digital-approval-text">No handwritten signature required inside this PDF.</div>
              </div>
            </div>
            <div class="party-card">
              <div class="party-header">
                <div class="party-icon">&#128100;</div>
                <div class="party-name">${escapeHtml(receiverName)}</div>
              </div>
              <div class="info-row"><div class="info-label">Phone</div><div class="info-value">${valueOrPlaceholder(receiverPhone)}</div></div>
              <div class="digital-approval-box">
                <div class="digital-approval-label">Digital approval</div>
                <div class="digital-approval-text">No handwritten signature required inside this PDF.</div>
              </div>
            </div>
          </div>

          <div class="footer-note">This is a computer-generated contract PDF. All times are shown in East Africa Time (EAT, UTC+3).</div>
        </div>
      </body>
    </html>
  `;
};

export const generateShipmentContract = async (
  shipment: ShipmentView,
): Promise<string> => {
  // Unique, non-enumerable filename: shipment ref + hash suffix.
  // The hash (timestamped) prevents both enumeration and file-overwrite races
  // when two triggers generate the PDF for the same shipment.
  const id = shipment.requestNo || shipment.id;
  const suffix = crypto
    .createHash("sha256")
    .update(`${id}-${Date.now()}`)
    .digest("hex")
    .slice(0, 16);
  const filename = `${id}-${suffix}.pdf`;

  // Sanitize: ensure filename contains no path-traversal sequences (loop until clean)
  let sanitized = filename;
  while (/\.\.\/|\.\.\\|\\0/.test(sanitized)) {
    sanitized = sanitized.replace(/\.\.\/|\.\.\\/g, "").replace(/\0/g, "");
  }

  let browser: any;
  try {
    const { default: puppeteer } = await import("puppeteer");
    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(15_000);
    page.setDefaultTimeout(15_000);
    const html = await buildContractHtml(shipment);

    await page.setContent(html, {
      waitUntil: "domcontentloaded",
      timeout: 15_000,
    });
    const pdfBuffer = Buffer.from(
      await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
      }),
    );

    // If Supabase S3 is configured, upload buffer and create metadata record
    const s3conf = config.contracts.s3 || {};
    if (
      s3conf.endpoint &&
      s3conf.bucket &&
      s3conf.accessKeyId &&
      s3conf.secretAccessKey
    ) {
      const key = `contracts/${sanitized}`;
      try {
        const uploaded = await s3Service.uploadBuffer(
          s3conf.bucket,
          key,
          pdfBuffer,
          "application/pdf",
        );

        // store metadata in ContractPdf table and keep backward-compatible contractPdfUrl on FreightRequest
        if (!("contractPdf" in prisma)) {
          throw new Error("contractPdf model not found in Prisma schema");
        }
        const pdfData: ContractPdfCreateData = {
          freightRequestId: shipment.id,
          url: uploaded.url,
          bucket: uploaded.bucket,
          key: uploaded.key,
          size: uploaded.size,
          contentType: uploaded.contentType,
        };
        const model = (prisma as Record<string, any>).contractPdf;
        await model.create({ data: pdfData });

        // update freight request record (non-blocking callers should rely on existing flow)
        await prisma.freightRequest.update({
          where: { id: shipment.id },
          data: { contractPdfUrl: uploaded.url },
        });

        return uploaded.url;
      } catch (err) {
        logger.error({ err }, "Failed to upload contract to S3 — falling back to local storage");
      }
    }

    // fallback: write to local storage
    const storagePath = config.contracts.storagePath || "public/contracts";
    const absoluteStorage = path.resolve(process.cwd(), storagePath);

    // Path-traversal guard: ensure resolved path stays within the intended directory
    const filePath = path.resolve(absoluteStorage, sanitized);
    if (!filePath.startsWith(absoluteStorage + path.sep)) {
      throw new Error("Path traversal detected in contract filename");
    }

    await fs.promises.mkdir(absoluteStorage, { recursive: true });
    await fs.promises.writeFile(filePath, pdfBuffer);

    // Return a server-relative path so the URL never goes stale when the
    // backend host/IP changes. Clients resolve "/contracts/<file>" against
    // their configured backend origin at open-time.
    return `/contracts/${sanitized}`;
  } finally {
    if (browser) await browser.close();
  }
};

export default { generateShipmentContract };
