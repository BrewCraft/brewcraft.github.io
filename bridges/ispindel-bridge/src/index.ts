import { loadConfig } from "./config.js";
import { createHttpServer } from "./http-server.js";

async function main() {
  try {
    loadConfig();
    const httpServer = createHttpServer();
    await httpServer.start();
    console.log("iSpindel bridge started");
  } catch (err) {
    console.error("Failed to start iSpindel bridge:", err);
    process.exit(1);
  }
}

process.on("SIGINT", async () => {
  console.log("\nShutting down...");
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\nShutting down...");
  process.exit(0);
});

main();
