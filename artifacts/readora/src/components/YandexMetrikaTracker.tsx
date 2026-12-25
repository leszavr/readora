import { useEffect } from "react";
import { useLocation } from "wouter";
import { trackMetrikaPage } from "@/lib/yandex-metrika";

export function YandexMetrikaTracker() {
  const [location] = useLocation();

  useEffect(() => {
    trackMetrikaPage(window.location.pathname, window.location.search, window.location.hash);
  }, [location]);

  return null;
}
