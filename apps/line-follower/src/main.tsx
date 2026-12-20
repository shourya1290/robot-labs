import React from "react";
import ReactDOM from "react-dom/client";
import { UiPrefsProvider } from "@robot-labs/ui-kit";
import App from "./App";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UiPrefsProvider>
      <App />
    </UiPrefsProvider>
  </React.StrictMode>
);
