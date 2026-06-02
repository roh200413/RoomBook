import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import AdminApp from "./AdminApp";
import "./styles.css";

const routeKey = `${window.location.pathname}${window.location.search}${window.location.hash}`.toLowerCase();
const RootComponent = routeKey.includes("admin") ? AdminApp : App;

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <RootComponent />
  </React.StrictMode>
);
