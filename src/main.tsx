import React from "react";
import ReactDOM from "react-dom/client";
import "./liquidGlass.css";
import App from "./App";
import { LocaleProvider } from "./i18nContext";

const rootElement = document.getElementById("root") as HTMLElement;

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <LocaleProvider>
      <App />
    </LocaleProvider>
  </React.StrictMode>,
);
