import { createRoot, hydrateRoot } from "react-dom/client";
import { Router as WouterRouter } from "wouter";
import App from "./App";
import { AboutPage } from "@/components/AboutPage";
import { AppProviders } from "@/components/AppProviders";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { FeedbackPrompt } from "@/components/FeedbackPrompt";
import { YandexMetrikaTracker } from "@/components/YandexMetrikaTracker";
import { LandingPage } from "@/components/LandingPage";
import { CatalogPage } from "@/components/CatalogPage";
import { CatalogBookPage } from "@/components/CatalogBookPage";
import type { LandingData } from "@/landing-data";
import type { CatalogBookData, CatalogListData } from "@/catalog-data";
import { initErrorMonitoring } from "@/lib/error-monitoring";
import "./index.css";

void initErrorMonitoring();

const root = document.getElementById("root")!;
const landingDataElement = document.getElementById("landing-data");
const catalogDataElement = document.getElementById("catalog-data");

function readLandingData(): LandingData | null {
  if (!landingDataElement?.textContent) return null;
  try {
    const data = JSON.parse(landingDataElement.textContent) as LandingData;
    return Array.isArray(data.popularBooks) && isMaintenanceStatus(data.maintenanceStatus) && isRegistrationStatus(data.registrationStatus)
      ? data
      : null;
  } catch {
    return null;
  }
}

function isMaintenanceStatus(value: unknown): value is LandingData["maintenanceStatus"] {
  if (!value || typeof value !== "object") return false;
  const status = value as Record<string, unknown>;
  return (
    typeof status.enabled === "boolean" &&
    (typeof status.reason === "string" || status.reason === null) &&
    (typeof status.eta === "string" || status.eta === null) &&
    (typeof status.message === "string" || status.message === null)
  );
}

function isRegistrationStatus(value: unknown): value is LandingData["registrationStatus"] {
  return !!value && typeof value === "object" && typeof (value as Record<string, unknown>).enabled === "boolean";
}

function isCatalogData(value: unknown): value is CatalogListData | CatalogBookData {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  if (data.kind === "list") {
    return Array.isArray(data.items) && typeof data.total === "number" && Array.isArray(data.genres);
  }
  if (data.kind === "book") {
    return !!data.edition && typeof data.edition === "object" && Array.isArray(data.chapters);
  }
  return false;
}

function readCatalogData(): CatalogListData | CatalogBookData | null {
  if (!catalogDataElement?.textContent) return null;
  try {
    const data = JSON.parse(catalogDataElement.textContent) as CatalogListData | CatalogBookData;
    return isCatalogData(data) ? data : null;
  } catch {
    return null;
  }
}

const landingData = location.pathname === "/" ? readLandingData() : null;
const catalogData = location.pathname === "/catalog" || location.pathname.startsWith("/catalog/")
  ? readCatalogData()
  : null;
if (landingData) {
  hydrateRoot(
    root,
    <ErrorBoundary>
      <AppProviders>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <YandexMetrikaTracker />
          <FeedbackPrompt />
          <LandingPage
            popularBooks={landingData.popularBooks}
            maintenanceStatus={landingData.maintenanceStatus}
            registrationStatus={landingData.registrationStatus}
          />
        </WouterRouter>
      </AppProviders>
    </ErrorBoundary>,
  );
} else if (location.pathname === "/about") {
  hydrateRoot(
    root,
    <ErrorBoundary>
      <AppProviders>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <YandexMetrikaTracker />
          <FeedbackPrompt />
          <AboutPage />
        </WouterRouter>
      </AppProviders>
    </ErrorBoundary>,
  );
} else if (catalogData) {
  hydrateRoot(
    root,
    <ErrorBoundary>
      <AppProviders>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")} ssrPath={location.pathname}>
          <YandexMetrikaTracker />
          <FeedbackPrompt />
          {catalogData.kind === "list" ? <CatalogPage data={catalogData} /> : <CatalogBookPage data={catalogData} />}
        </WouterRouter>
      </AppProviders>
    </ErrorBoundary>,
  );
} else {
  createRoot(root).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  );
}

if ("serviceWorker" in navigator) {
	window.addEventListener("load", () => {
		void navigator.serviceWorker.register("/sw.js");
	});
}
