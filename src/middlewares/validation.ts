/**
 * @file validation.ts
 * @description Middleware for validating request parts (body, query, params, headers)
 * using either:
 * 1) a schema map: { body?: zodSchema, query?: zodSchema, ... }
 * 2) a full wrapped request schema: z.object({ body: ..., query: ..., ... })
 */

import type { Request, Response, NextFunction } from "express";
import { z, type ZodError, type ZodSchema } from "zod";
import CustomError from "../utils/customError";

type RequestParts = "body" | "query" | "params" | "headers";
type RequestLike = Partial<Record<RequestParts, unknown>>;

type SchemaMap = Partial<Record<RequestParts, ZodSchema<any>>>;
type WrappedRequestSchema = ZodSchema<any>;

/**
 * Replace a request part with the value produced by schema validation.
 *
 * Express 5 exposes `req.query` as a getter-only property that re-parses the raw
 * query string on every access. Plain assignment throws
 * ("which has only a getter"), and mutating the returned object is silently
 * discarded because the next access re-parses from scratch. Both failures are
 * silent from the caller's perspective: validation appears to succeed while
 * downstream handlers keep reading unvalidated, uncoerced input.
 *
 * `Object.defineProperty` on the request instance shadows the prototype getter,
 * so defineProperty succeeds and the parsed value is what handlers observe.
 */
const setRequestPart = (req: Request, key: RequestParts, value: unknown): void => {
  const target = req as unknown as Record<string, unknown>;
  const descriptor = Object.getOwnPropertyDescriptor(target, key);

  // Already an own data property (e.g. set by a prior middleware): assign.
  if (descriptor && descriptor.writable) {
    target[key] = value;
    return;
  }

  try {
    Object.defineProperty(req, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    return;
  } catch {
    // Last resort for exotic/proxied request objects: mutate in place.
    const current = target[key];
    if (
      current &&
      typeof current === "object" &&
      value &&
      typeof value === "object" &&
      !Array.isArray(current) &&
      !Array.isArray(value)
    ) {
      Object.keys(current).forEach((k) => delete (current as Record<string, unknown>)[k]);
      Object.assign(current as Record<string, unknown>, value as Record<string, unknown>);
    }
  }
};

/**
 * Type guard: checks if input appears to be a schema map object
 * (keys are request parts and values are zod schemas).
 */
const isSchemaMap = (input: unknown): input is SchemaMap => {
  if (!input || typeof input !== "object") return false;

  const obj = input as Record<string, unknown>;
  const allowedKeys: RequestParts[] = ["body", "query", "params", "headers"];
  const keys = Object.keys(obj);

  if (keys.length === 0) return false;
  if (!keys.every((k) => allowedKeys.includes(k as RequestParts))) return false;

  return keys.every((k) => {
    const maybeSchema = obj[k] as unknown;
    return (
      !!maybeSchema &&
      typeof maybeSchema === "object" &&
      typeof (maybeSchema as any).safeParse === "function"
    );
  });
};

/**
 * Build request payload object from request parts present in schema map.
 */
const pickRequestParts = (req: Request, schemaMap: SchemaMap): RequestLike => {
  const keys = Object.keys(schemaMap) as RequestParts[];

  return keys.reduce<RequestLike>((acc, key) => {
    acc[key] = (req as any)[key];
    return acc;
  }, {});
};

/**
 * Build wrapped schema from map:
 * { body: z.object(...) } -> z.object({ body: z.object(...) })
 */
const wrapSchemaMap = (schemaMap: SchemaMap): ZodSchema<any> => {
  const keys = Object.keys(schemaMap) as RequestParts[];

  const shape = keys.reduce<Record<string, ZodSchema<any>>>((acc, key) => {
    acc[key] = schemaMap[key] as ZodSchema<any>;
    return acc;
  }, {});

  return z.object(shape);
};

/**
 * Format a single Zod issue into a readable, clear field path and message.
 */
function formatZodIssue(issue: ZodError["issues"][number]): {
  field: string;
  message: string;
} {
  let pathSegments = [...issue.path];
  if (
    pathSegments.length > 0 &&
    ["body", "query", "params", "headers"].includes(String(pathSegments[0]))
  ) {
    pathSegments = pathSegments.slice(1);
  }

  const field = pathSegments.map(String).join(".") || "root";
  let message = issue.message;

  if (issue.code === "invalid_type" && (issue as any).received === "undefined") {
    message = field === "root" ? "Value is required" : `'${field}' is required`;
  } else if (
    field !== "root" &&
    !message.toLowerCase().startsWith(field.toLowerCase()) &&
    !message.toLowerCase().startsWith(`'${field.toLowerCase()}'`)
  ) {
    message = `${field}: ${message}`;
  }

  return { field, message };
}

/**
 * Validate request by either:
 * - schema map ({ body, query, params, headers })
 * - wrapped request zod schema (z.object({ body: ..., query: ... }))
 */
export const validate =
  (schemaOrMap: SchemaMap | WrappedRequestSchema) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    let schemaToUse: ZodSchema<any>;
    let payload: unknown;

    if (isSchemaMap(schemaOrMap)) {
      schemaToUse = wrapSchemaMap(schemaOrMap);
      payload = pickRequestParts(req, schemaOrMap);
    } else {
      // Assume full wrapped request schema (e.g. registerSchema with { body: ... })
      schemaToUse = schemaOrMap as ZodSchema<any>;
      payload = {
        body: req.body,
        query: req.query,
        params: req.params,
        headers: req.headers,
      };
    }

    const result = schemaToUse.safeParse(payload);

    if (!result.success) {
      const error = result.error as ZodError;
      const formatted = error.issues.map(formatZodIssue);
      const errorMessage = formatted.map((f) => f.message).join(", ");
      const customErr = new CustomError(400, errorMessage || "Validation failed");
      (customErr as any).errors = formatted;
      next(customErr);
      return;
    }

    // Optional sanitization pass-through: replace request parts with parsed output
    // for map-based validation
    if (isSchemaMap(schemaOrMap)) {
      const parsed = result.data as RequestLike;
      const keys = Object.keys(schemaOrMap) as RequestParts[];
      for (const key of keys) {
        setRequestPart(req, key, parsed[key]);
      }
      next();
      return;
    }

    // for wrapped schema validation
    const parsed = result.data as RequestLike;
    if ("body" in parsed) setRequestPart(req, "body", parsed.body);
    if ("query" in parsed) setRequestPart(req, "query", parsed.query);
    if ("params" in parsed) setRequestPart(req, "params", parsed.params);
    if ("headers" in parsed) setRequestPart(req, "headers", parsed.headers);

    next();
  };
