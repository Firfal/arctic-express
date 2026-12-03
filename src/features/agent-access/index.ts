import "server-only";
import { createAgentAccess } from "./server";
export { createAgentAccess } from "./server";
const shared = globalThis as typeof globalThis & { __arcticAgentAccess?: ReturnType<typeof createAgentAccess> };
export async function handleMcpRequest(request: Request): Promise<Response> {
  shared.__arcticAgentAccess ??= createAgentAccess();
  return shared.__arcticAgentAccess.handleRequest(request);
}
