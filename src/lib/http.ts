/**
 * JSON helpers for route handlers (issue #11). Every error answer has the
 * `ApiError` shape from the contract.
 */
import type { ApiError, ApiErrorCode } from "@/lib/contract";

export function jsonError(status: number, code: ApiErrorCode, message: string, issue?: number): Response {
  const body: ApiError = { error: issue === undefined ? { code, message } : { code, message, issue } };
  return Response.json(body, { status });
}

/** What every stub route answers until its owner builds it. */
export function notImplemented(issue: number, what: string): Response {
  return jsonError(501, "not_implemented", `${what} is not implemented yet. See issue #${issue}.`, issue);
}

/** What every stub module function throws until its owner builds it. */
export class NotImplementedError extends Error {
  constructor(
    public readonly issue: number,
    what: string,
  ) {
    super(`${what} is not implemented yet. See issue #${issue}.`);
    this.name = "NotImplementedError";
  }
}
