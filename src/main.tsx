import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { warmLeaderboards } from "./features/leaderboards/leaderboardQuery";
import { queryClient } from "./lib/query-client";
import { restoreSavedQueries, startSavingQueries } from "./lib/savedQueries";
import "./styles.css";

// Before the first render, so the last visit's data is drawn straight away.
restoreSavedQueries(queryClient);
startSavingQueries(queryClient);
// After the opening page's own requests.
setTimeout(() => void warmLeaderboards(queryClient), 1_000);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
);
