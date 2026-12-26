import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "tw.edu.ntut.cdcamp",
  appName: "CD CAMP",
  webDir: "capacitor-www",
  server: {
    url: "https://ntutcdcamp.vercel.app",
    cleartext: false,
    androidScheme: "https",
    errorPath: "index.html",
    allowNavigation: [
      "ntutcdcamp.vercel.app",
      "*.firebaseapp.com",
      "*.googleapis.com",
    ],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#0B1012",
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    FirebaseAuthentication: {
      // Keep Firebase Web SDK as single source of truth for Firestore & Auth session;
      // Android native layer only performs Google Sign-In and returns idToken.
      skipNativeAuth: true,
      providers: ["google.com"],
    },
  },
};

export default config;
