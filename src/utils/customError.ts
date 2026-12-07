class CustomError extends Error {
  statusCode: number;
  isOperational: boolean;

  /**
   * Create a CustomError.
   * @param statusCode - HTTP status code (e.g., 404, 500).
   * @param message - Error message.
   * @param isOperational - Whether the error is operational or a programming error.
   * @param stack - Optional error stack trace.
   */
  constructor(
    statusCode: number,
    message: string,
    isOperational = true,
    stack = "",
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
    this.statusCode = statusCode;
    this.isOperational = isOperational;
  }
}

export default CustomError;
