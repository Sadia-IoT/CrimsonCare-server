import type { ErrorRequestHandler, NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { AppError } from "../utils/app-error";

export function notFound(
  request: Request,
  response: Response,
  _next: NextFunction,
): void {
  response.status(404).json({
    success: false,
    message: `Route not found: ${request.method} ${request.originalUrl}`,
  });
}

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof AppError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.details === undefined ? {} : { errors: error.details }),
    });
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    response.status(400).json({
      success: false,
      message: "Request validation failed.",
      errors: Object.values(error.errors).map((item) => item.message),
    });
    return;
  }

  if (isDuplicateKeyError(error)) {
    response.status(409).json({
      success: false,
      message: "A record with the supplied unique value already exists.",
    });
    return;
  }

  if (error instanceof SyntaxError && "body" in error) {
    response.status(400).json({ success: false, message: "Malformed JSON request body." });
    return;
  }

  console.error(error);
  response.status(500).json({ success: false, message: "Internal server error." });
};

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}
