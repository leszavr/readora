import { useEffect } from "react";
import { useGetAvailableGiftEditions } from "@workspace/api-client-react";
import { Gift, Landmark, Library, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";

const ONBOARDING_KEY = "readora.giftEditions.onboardingSeen";
const DISMISSED_COUNT_KEY = "readora.giftEditions.dismissedCount";
const ONBOARDING_AUTO_DISMISS_DELAY_MS = 8_000;

export function GiftEditionsBanner({ hasGiftBooks }: Readonly<{ hasGiftBooks: boolean }>) {
  const [onboardingSeen, setOnboardingSeen] = useLocalStorageState(ONBOARDING_KEY, false);
  const [dismissedCount, setDismissedCount] = useLocalStorageState<number | null>(DISMISSED_COUNT_KEY, null);
  const { data, isLoading } = useGetAvailableGiftEditions();
  const availableCount = data?.availableCount ?? 0;

  useEffect(() => {
    if (isLoading || !hasGiftBooks || onboardingSeen || availableCount > 0) return;

    const timeoutId = window.setTimeout(() => setOnboardingSeen(true), ONBOARDING_AUTO_DISMISS_DELAY_MS);
    return () => window.clearTimeout(timeoutId);
  }, [availableCount, hasGiftBooks, isLoading, onboardingSeen, setOnboardingSeen]);

  if (availableCount > 0 && dismissedCount !== availableCount) {
    return (
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
        <Landmark className="hidden h-6 w-6 shrink-0 text-primary sm:block" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">Подарок для новых читателей: {availableCount} книг мировой классики</p>
          <p className="text-muted-foreground">Это произведения из категории «Мировое достояние» — классика, которую можете читать уже сейчас. Откройте каталог подарочных книг и добавляйте понравившиеся в свою библиотеку.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" className="gap-2" asChild>
            <a href="/catalog"><Library className="h-4 w-4" /> Открыть каталог</a>
          </Button>
          <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => setDismissedCount(availableCount)} aria-label="Скрыть">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  if (hasGiftBooks && !onboardingSeen) {
    return (
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
        <Gift className="hidden h-6 w-6 shrink-0 text-primary sm:block" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium">Мы добавили в вашу библиотеку книги из категории «Мировое достояние»</p>
          <p className="text-muted-foreground">
            Начните читать прямо сейчас. Описание и обложку можно изменить, а книгу — удалить, как любую свою. Место в квоте они не занимают.
          </p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          className="h-9 w-9 shrink-0"
          onClick={() => setOnboardingSeen(true)}
          aria-label="Скрыть уведомление"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return null;
}
