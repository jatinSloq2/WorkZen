export type ApiSuccess<T> = { success: true; data: T };
export type ApiFailure = {
  success: false;
  message: string;
  /** Stable machine-readable code, e.g. EMAIL_NOT_VERIFIED. */
  code?: string;
  /** Field errors keyed by field name. */
  errors?: Record<string, string[]>;
};
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
