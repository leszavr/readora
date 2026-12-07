import { lazy, Suspense, useState } from "react";
import { Layout } from "@/components/Layout";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Users, BookCopy, BarChart2, Bug, Settings, ShieldCheck, Tags, Mail, Inbox, LineChart, Gift, MessageSquareText, HardDrive, Megaphone } from "lucide-react";
import { Link, useRoute } from "wouter";

const AdminStats = lazy(() => import("@/pages/admin/AdminStats"));
const AdminErrors = lazy(() => import("@/pages/admin/AdminErrors").then(({ AdminErrors }) => ({ default: AdminErrors })));
const AdminUsers = lazy(() => import("@/pages/admin/AdminUsers"));
const AdminBooks = lazy(() => import("@/pages/admin/AdminBooks"));
const AdminGenres = lazy(() => import("@/pages/admin/AdminGenres"));
const AdminSettings = lazy(() => import("@/pages/admin/AdminSettings"));
const AdminSmtp = lazy(() => import("@/pages/admin/AdminSmtp").then(({ AdminSmtp }) => ({ default: AdminSmtp })));
const AdminEmails = lazy(() => import("@/pages/admin/AdminEmails"));
const AdminGiftEditions = lazy(() => import("@/pages/admin/AdminGiftEditions"));
const AdminAnalytics = lazy(() => import("@/pages/admin/AdminAnalytics"));
const AdminFeedback = lazy(() => import("@/pages/admin/AdminFeedback"));
const AdminAnnouncements = lazy(() => import("@/pages/admin/AdminAnnouncements"));
const AdminExternalStorage = lazy(() => import("@/pages/admin/AdminExternalStorage"));

const TABS = [
  { id: "stats", label: "Обзор", icon: BarChart2 },
  { id: "errors", label: "Мониторинг ошибок", icon: Bug },
  { id: "analytics", label: "Аналитика", icon: LineChart },
  { id: "feedback", label: "Отзывы", icon: MessageSquareText },
  { id: "announcements", label: "Оповещения", icon: Megaphone },
  { id: "users", label: "Пользователи", icon: Users },
  { id: "books", label: "Книги", icon: BookCopy },
  { id: "gift-editions", label: "Подарочные издания", icon: Gift },
  { id: "genres", label: "Жанры", icon: Tags },
  { id: "email", label: "Email", icon: Mail },
  { id: "saved-emails", label: "Письма", icon: Inbox },
  { id: "external-storage", label: "Хранилища", icon: HardDrive },
  { id: "settings", label: "Настройки", icon: Settings },
] as const;

type TabId = typeof TABS[number]["id"];
const errorsPath = "/admin/errors";

export default function AdminPage() {
  const { isAdmin } = useAuth();
  const [overviewTab, setOverviewTab] = useState<Exclude<TabId, "errors">>("stats");
  const [showErrors] = useRoute(errorsPath);
  const tab = showErrors ? "errors" : overviewTab;
  const visibleTabs = isAdmin ? TABS : TABS.filter(({ id }) => id !== "analytics" && id !== "feedback" && id !== "errors");

  return (
    <ProtectedRoute adminOnly>
      <Layout>
        <div className="max-w-7xl mx-auto px-4 py-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">Панель управления</h1>
              <p className="text-muted-foreground text-sm">Администрирование системы</p>
            </div>
          </div>

          <div className="flex flex-col gap-6 md:flex-row md:items-start">
            {/* Навигация: горизонтальная прокрутка на мобильных, левый сайдбар на md+ */}
            <nav aria-label="Разделы админки" className="-mx-4 overflow-x-auto px-4 md:sticky md:top-20 md:mx-0 md:w-56 md:shrink-0 md:overflow-visible md:px-0">
              <ul className="flex w-max gap-1 rounded-xl bg-muted p-1 md:w-full md:flex-col">
                {visibleTabs.map(({ id, label, icon: Icon }) => {
                  const navProps = {
                    "aria-current": tab === id ? "page" as const : undefined,
                    className: cn(
                      "flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors",
                      tab === id
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
                    ),
                  };
                  const content = <><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}</>;

                  return (
                    <li key={id}>
                      {id === "errors" ? (
                        <Link href={errorsPath} {...navProps}>{content}</Link>
                      ) : showErrors ? (
                        <Link href="/admin" onClick={() => setOverviewTab(id)} {...navProps}>{content}</Link>
                      ) : (
                        <button type="button" onClick={() => setOverviewTab(id)} {...navProps}>{content}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </nav>

            <section className="min-w-0 flex-1">
              <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-muted" />}>
                {tab === "stats" && <AdminStats />}
                {tab === "errors" && (isAdmin ? <AdminErrors /> : <p role="alert" className="text-sm text-muted-foreground">Мониторинг ошибок доступен только системным администраторам.</p>)}
                {tab === "analytics" && isAdmin && <AdminAnalytics />}
                {tab === "feedback" && isAdmin && <AdminFeedback />}
                {tab === "announcements" && <AdminAnnouncements />}
                {tab === "users" && <AdminUsers />}
                {tab === "books" && <AdminBooks />}
                {tab === "gift-editions" && <AdminGiftEditions />}
                {tab === "genres" && <AdminGenres />}
                {tab === "email" && <AdminSmtp />}
                {tab === "saved-emails" && <AdminEmails />}
                {tab === "external-storage" && isAdmin && <AdminExternalStorage />}
                {tab === "settings" && <AdminSettings />}
              </Suspense>
            </section>
          </div>
        </div>
      </Layout>
    </ProtectedRoute>
  );
}
