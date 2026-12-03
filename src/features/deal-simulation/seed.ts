/** CLI for the payment simulation. Prints the path for a fresh pending receipt. */
import { existsSync } from "node:fs";
import { seedSimulatedDeal } from "./index";

if (existsSync(".env")) process.loadEnvFile();
try {
  console.log(`/deal/${seedSimulatedDeal()}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not seed a simulated deal.");
  process.exitCode = 1;
}
