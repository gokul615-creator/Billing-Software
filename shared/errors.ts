export class AppServiceError extends Error {
  public readonly code: string;
  public readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppServiceError';
    this.code = code;
    this.details = details;
  }
}
