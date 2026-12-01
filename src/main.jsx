import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App.jsx"
import "./index.css"
import "./site/index.css"
import { runReassignInactiveMigration } from "./localDb/migrations/2026_11_30_reassign_inactive.js"

runReassignInactiveMigration()

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
