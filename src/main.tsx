import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { bootstrapApplication } from "./lib/application-bootstrap";
import { captureCloudTokenFromUrl, supportedCloudProviders } from "./lib/cloud-sync";

for (const provider of supportedCloudProviders) {
  captureCloudTokenFromUrl(provider);
}

bootstrapApplication({
  getContainer: () => document.getElementById("root"),
  createRoot: (container) => createRoot(container),
  createElement: () => <App />,
  mount: (root, element) => root.render(element),
});
