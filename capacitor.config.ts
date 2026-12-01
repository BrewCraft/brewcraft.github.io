import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.brewcraft.app',
  appName: 'BrewCraft',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  android: {
    allowMixedContent: true,
    captureInput: true,
    webContentsDebuggingEnabled: true
  },
  ios: {
    contentInset: 'automatic',
    scrollEnabled: true
  },
  plugins: {
    BluetoothLe: {
      displayStrings: {
        scanning: "Procurando Tilt Hydrometer...",
        cancel: "Cancelar",
        availableDevices: "Dispositivos disponíveis",
        noDeviceFound: "Nenhum Tilt encontrado",
        locationOn: "Ative a localização para escanear dispositivos BLE"
      }
    },
    LocalNotifications: {
      smallIcon: "ic_stat_icon_config_sample",
      iconColor: "#1e3a5f"
    },
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: true,
      backgroundColor: "#eef3fb",
      androidScaleType: "CENTER_CROP",
      showSpinner: false
    }
  }
};

export default config;
