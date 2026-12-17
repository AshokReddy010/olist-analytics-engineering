import { lazy, Suspense } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Shell } from "@/components/Shell";
import { Empty, Skeleton } from "@/components/ui";
import { queryClient } from "@/lib/queryClient";
import { ThemeProvider } from "@/lib/theme";

const Overview = lazy(() => import("@/pages/Overview"));
const Sales = lazy(() => import("@/pages/Sales"));
const Orders = lazy(() => import("@/pages/Orders"));
const Delivery = lazy(() => import("@/pages/Delivery"));
const Sellers = lazy(() => import("@/pages/Sellers"));
const Customers = lazy(() => import("@/pages/Customers"));
const Products = lazy(() => import("@/pages/Products"));
const Reviews = lazy(() => import("@/pages/Reviews"));
const Acquisition = lazy(() => import("@/pages/Acquisition"));
const Forecast = lazy(() => import("@/pages/Forecast"));
const Metrics = lazy(() => import("@/pages/Metrics"));
const Quality = lazy(() => import("@/pages/Quality"));
const About = lazy(() => import("@/pages/About"));


function NotFound() {
  return <Empty>This page does not exist. Use the menu or press Ctrl+K to search.</Empty>;
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <HashRouter>
          <Suspense fallback={<Skeleton height={400} />}>
            <Routes>
              <Route element={<Shell />}>
                <Route index element={<Overview />} />
                <Route path="sales" element={<Sales />} />
                <Route path="orders" element={<Orders />} />
                <Route path="delivery" element={<Delivery />} />
                <Route path="sellers" element={<Sellers />} />
                <Route path="customers" element={<Customers />} />
                <Route path="products" element={<Products />} />
                <Route path="reviews" element={<Reviews />} />
                <Route path="acquisition" element={<Acquisition />} />
                <Route path="forecast" element={<Forecast />} />
                <Route path="metrics" element={<Metrics />} />
                <Route path="quality" element={<Quality />} />
                <Route path="about" element={<About />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </Suspense>
        </HashRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
