import { Suspense, lazy } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { RequireAdmin } from "@/components/RequireAdmin";
import { AuthProvider } from "@/contexts/AuthContext";
import { SupplierProvider } from "@/contexts/SupplierContext";
import { useSettings } from "@/hooks/useSettings";
import { useApplyTheme } from "@/hooks/useTheme";
import { ErrorBoundary } from "@/components/ErrorBoundary";

// Lazy loading des pages pour optimiser le bundle et les performances
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const DashboardAdmin = lazy(() => import("@/pages/DashboardAdmin"));
const AdminUsers = lazy(() => import("@/pages/AdminUsers"));
const Products = lazy(() => import("@/pages/Products"));
const Stock = lazy(() => import("@/pages/Stock"));
const Forecasting = lazy(() => import("@/pages/Forecasting"));
const DataManagement = lazy(() => import("@/pages/DataManagement"));
const AIModels = lazy(() => import("@/pages/AIModels"));
const Reports = lazy(() => import("@/pages/Reports"));
const Suppliers = lazy(() => import("@/pages/Suppliers"));
const Profile = lazy(() => import("@/pages/Profile"));
const Notifications = lazy(() => import("@/pages/Notifications"));
const Settings = lazy(() => import("@/pages/Settings"));
const ProductDetails = lazy(() => import("@/pages/ProductDetails"));
const ProductManagerPage = lazy(() => import("@/pages/ProductManagerPage"));
const Login = lazy(() => import("@/pages/Login"));
const Register = lazy(() => import("@/pages/Register"));
const NotFound = lazy(() => import("@/pages/NotFound"));
// Portail administrateur caché : volontairement absent de toute navigation.
const AdminPortal = lazy(() => import("@/pages/AdminPortal"));

// Achats / Ventes / Mouvements
const AchatPage = lazy(() => import("@/pages/achat-vente/AchatPage"));
const VentePage = lazy(() => import("@/pages/achat-vente/VentePage"));
const RetoursPage = lazy(() => import("@/pages/achat-vente/RetoursPage"));
const AnalysePage = lazy(() => import("@/pages/achat-vente/AnalysePage"));
const MouvementsPage = lazy(() => import("@/pages/achat-vente/MouvementsPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const PageLoader = () => (
  <div className="flex h-[50vh] w-full items-center justify-center">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
  </div>
);

const AppRoutes = () => {
  
  // Appliquer globalement l'accent (réglages) et le thème clair/sombre (data-theme sur <html>)
  useSettings();
  useApplyTheme();

  return (
    <>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          {/* Routes Publiques (sans Layout) */}
          <Route path="/" element={<Login />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/4dm1n" element={<AdminPortal />} />

          {/* Routes Protégées avec Layout persistant (Outlet) */}
          <Route element={<Layout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route element={<RequireAdmin />}>
              <Route path="/dashboard-admin" element={<DashboardAdmin />} />
              <Route path="/admin/users" element={<AdminUsers />} />
            </Route>
            <Route path="/products" element={<Products />} />
            <Route path="/stock" element={<Stock />} />
            <Route path="/forecasting" element={<Forecasting />} />
            {/* Les alertes de stock sont calculées dans Stock › Alertes ; l'ancienne page restait vide. */}
            <Route path="/alerts" element={<Navigate to="/stock?vue=alertes" replace />} />
            <Route path="/data" element={<DataManagement />} />
            <Route path="/models" element={<AIModels />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/product/:id" element={<ProductDetails />} />
            {/* Ancienne adresse du catalogue, sans lien dans le menu : gardée pour les favoris. */}
            <Route path="/product" element={<Navigate to="/products" replace />} />
            <Route path="/product-manager" element={<ProductManagerPage />} />

            <Route path="/buy-sell/achats" element={<AchatPage />} />
            <Route path="/buy-sell/ventes" element={<VentePage />} />
            <Route path="/buy-sell/retours" element={<RetoursPage />} />
            <Route path="/buy-sell/analyse" element={<AnalysePage />} />
            <Route path="/buy-sell/mouvements" element={<MouvementsPage />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
};

const App = () => {
  return (
    <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SupplierProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </TooltipProvider>
        </SupplierProvider>
      </AuthProvider>
    </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
