import { loadConfig } from "./config.js";
import { startPolling, stopPolling, getHttpServer } from "./http-server.js";
import { raptMqttClient } from "./mqtt-client.js";

async function main(): Promise<void> {
  try {
    const config = loadConfig();
    console.log("Configuration loaded");
    console.log(`RAPT API Base: ${config.RAPT_API_BASE}`);
    console.log(`Poll interval: ${config.RAPT_POLL_INTERVAL}ms`);
    console.log(`Bridge port: ${config.RAPT_BRIDGE_PORT}`);
    
    if (config.RAPT_DEVICE_FILTER) {
      console.log(`Device filter: ${config.RAPT_DEVICE_FILTER}`);
    }
    
    await raptMqttClient.connect();
    
    const server = getHttpServer();
    
    server.listen(config.RAPT_BRIDGE_PORT, () => {
      console.log(`RAPT Bridge listening on port ${config.RAPT_BRIDGE_PORT}`);
      console.log(`Health check: http://localhost:${config.RAPT_BRIDGE_PORT}/health`);
      console.log(`WebSocket: ws://localhost:${config.RAPT_BRIDGE_PORT}/stream`);
    });
    
    startPolling();
    
    const shutdown = async (signal: string) => {
      console.log(`\nReceived ${signal}, shutting down gracefully...`);
      stopPolling();
      await raptMqttClient.disconnect();
      
      server.close(() => {
        console.log("HTTP server closed");
        process.exit(0);
      });
      
      setTimeout(() => {
        console.error("Forced shutdown after timeout");
        process.exit(1);
      }, 10000);
    };
    
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
    
  } catch (error) {
    console.error("Failed to start RAPT Bridge:", error);
    process.exit(1);
  }
}

main();
