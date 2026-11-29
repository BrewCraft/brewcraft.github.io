import { getConfig } from "./config.js";

export interface RaptDevice {
  id: string;
  name: string;
  type: string;
  status: string;
  firmware_version?: string;
  created_at: string;
  updated_at: string;
}

export interface RaptTelemetry {
  device_id: string;
  gravity: number;
  temperature: number;
  battery: number;
  rssi: number;
  timestamp: string;
}

interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

class RaptClient {
  private token: string | null = null;
  private tokenExpiry: number = 0;
  private readonly config = getConfig();

  private async fetchWithRetry<T>(
    url: string,
    options: RequestInit,
    retries = 3
  ): Promise<T> {
    const backoff = [1000, 3000, 10000];
    
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await fetch(url, options);
        
        if (response.status === 401) {
          this.token = null;
          this.tokenExpiry = 0;
          if (attempt < retries) continue;
          throw new Error("Authentication failed after token refresh");
        }
        
        if (response.status === 429 || response.status >= 500) {
          if (attempt < retries) {
            await new Promise(r => setTimeout(r, backoff[attempt] || backoff[backoff.length - 1]));
            continue;
          }
        }
        
        if (!response.ok) {
          const text = await response.text();
          throw new Error(`RAPT API error: ${response.status} ${text}`);
        }
        
        return response.json() as Promise<T>;
      } catch (error) {
        if (attempt === retries) throw error;
        await new Promise(r => setTimeout(r, backoff[attempt] || backoff[backoff.length - 1]));
      }
    }
    
    throw new Error("Max retries exceeded");
  }

  async getToken(): Promise<string> {
    const now = Date.now();
    if (this.token && now < this.tokenExpiry - 5 * 60 * 1000) {
      return this.token;
    }

    const credentials = Buffer.from(
      `${this.config.RAPT_CLIENT_ID}:${this.config.RAPT_CLIENT_SECRET}`
    ).toString("base64");

    const data = await this.fetchWithRetry<TokenResponse>(
      `${this.config.RAPT_API_BASE}/oauth/token`,
      {
        method: "POST",
        headers: {
          "Authorization": `Basic ${credentials}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "grant_type=client_credentials",
      }
    );

    this.token = data.access_token;
    this.tokenExpiry = now + data.expires_in * 1000;
    return this.token;
  }

  async getDevices(): Promise<RaptDevice[]> {
    const token = await this.getToken();
    return this.fetchWithRetry<RaptDevice[]>(
      `${this.config.RAPT_API_BASE}/api/devices`,
      {
        headers: { "Authorization": `Bearer ${token}` },
      }
    );
  }

  async getTelemetry(deviceId: string): Promise<RaptTelemetry> {
    const token = await this.getToken();
    return this.fetchWithRetry<RaptTelemetry>(
      `${this.config.RAPT_API_BASE}/api/devices/${deviceId}/telemetry`,
      {
        headers: { "Authorization": `Bearer ${token}` },
      }
    );
  }

  isTokenValid(): boolean {
    return this.token !== null && Date.now() < this.tokenExpiry;
  }

  getTokenExpiry(): number {
    return this.tokenExpiry;
  }
}

export const raptClient = new RaptClient();
