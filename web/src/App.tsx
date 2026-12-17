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
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </Suspense>
        </HashRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
