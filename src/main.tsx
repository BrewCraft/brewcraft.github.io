import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { bootstrapApplication } from "./lib/application-bootstrap";

bootstrapApplication({
  getContainer: () => document.getElementById("root"),
  createRoot: (container) => createRoot(container),
  createElement: () => <App />,
  mount: (root, element) => root.render(element),
});
