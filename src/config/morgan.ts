import fs from "fs";
import path from "path";
import morgan from "morgan";
import type { Request, Response } from "express";
import config from "./config";

morgan.token(
  "message",
  (_req: Request, res: Response) => res.locals.errorMessage || "",
);

// Redact ?token= query param from logged URLs to prevent credential leakage
morgan.token("url-safe", (req: Request) =>
  req.originalUrl?.replace(/(\?|&)token=[^&]+/g, "$1token=[REDACTED]"),
);

const getIpFormat = (): string =>
  config.nodeEnv === "production" ? ":remote-addr" : "";

const logDir = path.join(process.cwd(), "logs");

if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const accessLogStream = fs.createWriteStream(path.join(logDir, "access.log"), {
  flags: "a",
});

const successHandlerFormat = `${getIpFormat()} :method :url-safe :status :response-time ms :user-agent :date[web]`;
const errorHandlerFormat = `${getIpFormat()} :method :url-safe :status :response-time ms :user-agent :date[web] - error-message: :message`;

export const successHandler = morgan(successHandlerFormat, {
  stream: accessLogStream,
  skip: (_req: Request, res: Response) => res.statusCode >= 400,
});

export const errorHandler = morgan(errorHandlerFormat, {
  stream: accessLogStream,
  skip: (_req: Request, res: Response) => res.statusCode < 400,
});
