import { lazy, Suspense } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { AppProviders } from "@/components/AppProviders";
import { AboutPage } from "@/components/AboutPage";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { FeedbackPrompt } from "@/components/FeedbackPrompt";
import { MaintenanceOverlay } from "@/components/MaintenanceOverlay";
import { YandexMetrikaTracker } from "@/components/YandexMetrikaTracker";
import { useMaintenanceStatus } from "@/hooks/use-maintenance-status";
import { useLocation } from "wouter";

const NotFound = lazy(() => import("@/pages/not-found"));
const HomePage = lazy(() => import("@/pages/HomePage"));
const LoginPage = lazy(() => import("@/pages/LoginPage"));
const RegisterPage = lazy(() => import("@/pages/RegisterPage"));
const LibraryPage = lazy(() => import("@/pages/LibraryPage"));
const BookPage = lazy(() => import("@/pages/BookPage"));
const ReaderPage = lazy(() => import("@/pages/ReaderPage"));
const ProfilePage = lazy(() => import("@/pages/ProfilePage"));
const AdminPage = lazy(() => import("@/pages/AdminPage"));
const ChangelogPage = lazy(() => import("@/pages/ChangelogPage"));
const VerifyEmailPage = lazy(() => import("@/pages/VerifyEmailPage"));
const ForgotPasswordPage = lazy(() => import("@/pages/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("@/pages/ResetPasswordPage"));
const ConfirmPasswordChangePage = lazy(() => import("@/pages/ConfirmPasswordChangePage"));
const TermsPage = lazy(() => import("@/pages/TermsPage"));
const PrivacyPage = lazy(() => import("@/pages/PrivacyPage"));
const HelpExternalStoragePage = lazy(() => import("@/pages/HelpExternalStoragePage"));
const CatalogListPage = lazy(() => import("@/pages/CatalogListPage"));
const CatalogBookViewPage = lazy(() => import("@/pages/CatalogBookViewPage"));
const CatalogChapterViewPage = lazy(() => import("@/pages/CatalogChapterViewPage"));

function Router() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <Switch>
        <Route path="/" component={HomePage} />
        <Route path="/about" component={AboutPage} />
        <Route path="/help/external-storage" component={HelpExternalStoragePage} />
        <Route path="/catalog" component={CatalogListPage} />
        <Route path="/catalog/:id" component={CatalogBookViewPage} />
        <Route path="/catalog/:id/chapter/:index" component={CatalogChapterViewPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/login" component={LoginPage} />
        <Route path="/register" component={RegisterPage} />
        <Route path="/verify/:token" component={VerifyEmailPage} />
        <Route path="/forgot-password" component={ForgotPasswordPage} />
        <Route path="/reset-password/:token" component={ResetPasswordPage} />
        <Route path="/confirm-password-change/:token" component={ConfirmPasswordChangePage} />
        <Route path="/library" component={LibraryPage} />
        <Route path="/book/:id" component={BookPage} />
        <Route path="/reader/:id" component={ReaderPage} />
        <Route path="/profile" component={ProfilePage} />
        <Route path="/changelog" component={ChangelogPage} />
        <Route path={/^\/admin(?:\/errors)?\/?$/} component={AdminPage} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function MaintenanceGate() {
  const [location] = useLocation();
  const { data: status } = useMaintenanceStatus();
  const isLoginPage = location === "/login" || location.startsWith("/login");

  return <MaintenanceOverlay status={status ?? null} isLoginPage={isLoginPage} />;
}

function App() {
  return (
    <ErrorBoundary>
      <AppProviders>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <YandexMetrikaTracker />
          <MaintenanceGate />
          <FeedbackPrompt />
          <Router />
        </WouterRouter>
      </AppProviders>
    </ErrorBoundary>
  );
}

export default App;
