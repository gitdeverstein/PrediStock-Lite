import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Compass } from "lucide-react";

const NotFound = () => {
  const { t } = useTranslation();
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <main id="contenu-principal" className="flex min-h-screen items-center justify-center bg-(--md-surface) p-6 text-foreground">
      <div className="max-w-md space-y-5 text-center">
        <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-(--md-primary-container) text-(--md-on-primary-container)">
          <Compass className="h-7 w-7" />
        </span>
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">{t("notFound.code")}</p>
          <h1 className="text-3xl font-bold tracking-tight">{t("notFound.title")}</h1>
          <p className="text-muted-foreground">{t("notFound.text")}</p>
        </div>
        <Link
          to="/"
          className="inline-flex h-10 items-center gap-2 rounded-full bg-(--md-primary) px-5 text-sm font-medium text-(--md-on-primary) hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          {t("notFound.home")}
        </Link>
      </div>
    </main>
  );
};

export default NotFound;
