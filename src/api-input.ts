export class ApiError extends Error {
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
  status: number;
}

export function object(
  value: unknown,
  fields: readonly string[],
): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ApiError("Expected a JSON object.");
  const extra = Object.keys(value).find((k) => !fields.includes(k));
  if (extra !== undefined) throw new ApiError("Unknown field: " + extra);
}
