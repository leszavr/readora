import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { getGetMeQueryKey, useLogin } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { Eye, EyeOff, Loader2, CheckCircle, Mail, AlertTriangle } from "lucide-react";
import { EmailVerificationModal } from "@/components/EmailVerificationModal";
import { useRegistrationStatus } from "@/hooks/use-registration-status";
import { VkIdOAuthList } from "@/components/VkIdOAuthList";
import { DeletionPendingScreen } from "@/components/DeletionPendingScreen";

export default function LoginPage() {
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { data: registrationStatus } = useRegistrationStatus();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showEmailVerificationModal, setShowEmailVerificationModal] =
    useState(false);
  const [pendingUserId, setPendingUserId] = useState<number | null>(null);
  // Аккаунт в процессе удаления: вход заблокирован, показываем
  // полноэкранный экран с датой очистки и контактами поддержки.
  const [deletionPendingUntil, setDeletionPendingUntil] = useState<string | null>(null);

  // Check for success messages in URL
  const params = new URLSearchParams(window.location.search);
  const justRegistered = params.get("registered") === "true";
  const emailVerified = params.get("verified") === "true";
  const deletionScheduled = params.get("deletion") === "scheduled";
  const deletionPendingParam = params.get("deletion") === "pending";
  // Возврат после входа (например, из гостевого ридера — сохранить книгу с прогрессом)
  const redirectAfterLogin = params.get("redirect");

  useEffect(() => {
    if (isAuthenticated) navigate(redirectAfterLogin?.startsWith("/") ? redirectAfterLogin : "/library");
  }, [isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  // OAuth-вход привёл на /login?deletion=pending&until=...: показываем
  // экран блокировки сразу (сессия не создавалась).
  useEffect(() => {
    if (!deletionPendingParam) return;
    const until = params.get("until");
    if (until) {
      const parsed = new Date(until);
      if (!Number.isNaN(parsed.getTime())) {
        setDeletionPendingUntil(parsed.toISOString());
        return;
      }
    }
    setDeletionPendingUntil(new Date().toISOString());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const {
    mutate: doLogin,
    isPending,
    error,
  } = useLogin({
    mutation: {
      onSuccess: (data) => {
        qc.setQueryData(getGetMeQueryKey(), data.user);
        qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
        navigate(redirectAfterLogin?.startsWith("/") ? redirectAfterLogin : "/library");
      },
      onError: (err) => {
        const errorData = err.data as {
          error?: string;
          userId?: number;
          code?: string;
          scheduledFor?: string;
        } | null;

        if (errorData?.code === "ACCOUNT_PENDING_DELETION") {
          setDeletionPendingUntil(errorData.scheduledFor ?? new Date().toISOString());
          return;
        }

        const errorMsg = errorData?.error ?? "";

        if (
          errorMsg.includes("Подтвердите email") ||
          errorMsg.includes("email")
        ) {
          // Try to extract userId from session or error response
          if (errorData?.userId) {
            setPendingUserId(errorData.userId);
          }
          setShowEmailVerificationModal(true);
        }
      },
    },
  });

  function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    doLogin({ data: { email, password, rememberMe } });
  }

  const errorMsg = error
    ? ((error.data as { error?: string } | null)?.error ?? "Ошибка входа")
    : null;

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center rounded-2xl bg-primary/10 px-4 py-3 mb-4">
            <img
              src="/readora-wordmark.webp"
              alt="Readora"
              className="h-8 w-auto"
              loading="eager"
              decoding="async"
            />
          </div>
          <p className="text-muted-foreground text-sm mt-1">
            Войдите в свою библиотеку
          </p>
          <Link href="/" className="inline-block mt-3 text-sm text-primary hover:underline">
            ← На главную
          </Link>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Вход</CardTitle>
            <CardDescription>Введите ваши данные для входа</CardDescription>
          </CardHeader>
          <CardContent>
            {justRegistered && (
              <Alert className="mb-4">
                <Mail className="h-4 w-4" />
                <AlertDescription>
                  Регистрация успешна! Проверьте вашу почту и перейдите по
                  ссылке для подтверждения email, затем войдите в систему.
                </AlertDescription>
              </Alert>
            )}

            {emailVerified && (
              <Alert className="mb-4">
                <CheckCircle className="h-4 w-4" />
                <AlertDescription>
                  Email успешно подтверждён! Теперь вы можете войти в систему.
                </AlertDescription>
              </Alert>
            )}

            {deletionScheduled && (
              <Alert className="mb-4">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  Аккаунт запланирован к удалению. Вход в него заблокирован —
                  для восстановления напишите в поддержку.
                </AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Пароль</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword ? "Скрыть пароль" : "Показать пароль"
                    }
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Switch
                    id="rememberMe"
                    checked={rememberMe}
                    onCheckedChange={setRememberMe}
                  />
                  <Label
                    htmlFor="rememberMe"
                    className="text-sm font-normal cursor-pointer"
                  >
                    Запомнить меня на этом устройстве
                  </Label>
                </div>
                <div className="text-right">
                  <Link
                    href="/forgot-password"
                    className="text-sm text-primary hover:underline"
                  >
                    Забыли пароль?
                  </Link>
                </div>
              </div>

              {errorMsg && (
                <p className="text-sm text-destructive">{errorMsg}</p>
              )}

              <Button type="submit" className="w-full" disabled={isPending}>
                {isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                ) : null}
                Войти
              </Button>
            </form>

            <div className="flex items-center gap-3 my-4">
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground whitespace-nowrap">или</span>
              <div className="h-px flex-1 bg-border" />
            </div>

            <a href="/api/auth/yandex" className="block w-full">
              <Button variant="outline" className="w-full">
                Войти через Яндекс
              </Button>
            </a>
            <VkIdOAuthList />

            {registrationStatus?.enabled === true && (
              <p className="text-center text-sm text-muted-foreground mt-4">
                Нет аккаунта?{" "}
                <Link
                  href="/register"
                  className="text-primary hover:underline font-medium"
                >
                  Зарегистрироваться
                </Link>
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <EmailVerificationModal
        isOpen={showEmailVerificationModal}
        onClose={() => {
          setShowEmailVerificationModal(false);
          setPendingUserId(null);
        }}
        userId={pendingUserId}
      />

      {deletionPendingUntil && (
        <DeletionPendingScreen scheduledFor={deletionPendingUntil} />
      )}
    </div>
  );
}
