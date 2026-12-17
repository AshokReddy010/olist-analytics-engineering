import { BadgeCheck, BarChart3, BookOpen, Boxes, Gauge, LineChart, Megaphone, MessageSquareText, PackageSearch, Ruler, Store, Truck, Users, type LucideIcon } from "lucide-react";

export interface NavItem { path: string; label: string; icon: LucideIcon; group: string; description: string }

export const NAV: NavItem[] = [
  { path: "/", label: "Overview", icon: Gauge, group: "Monitor", description: "Headline figures, trend and alerts" },
  { path: "/sales", label: "Sales", icon: BarChart3, group: "Monitor", description: "Revenue over time, breakdowns, period comparison" },
  { path: "/orders", label: "Orders", icon: PackageSearch, group: "Operate", description: "Search orders and open one in full" },
  { path: "/delivery", label: "Delivery", icon: Truck, group: "Operate", description: "Delivery by state, routes, promise accuracy" },
  { path: "/sellers", label: "Sellers", icon: Store, group: "Operate", description: "Scorecard against marketplace standards" },
  { path: "/customers", label: "Customers", icon: Users, group: "Understand", description: "Segments, cohorts, new against returning" },
  { path: "/products", label: "Products", icon: Boxes, group: "Understand", description: "Categories and products" },
  { path: "/reviews", label: "Reviews", icon: MessageSquareText, group: "Understand", description: "Review scores, delays and comments" },
  { path: "/acquisition", label: "Seller acquisition", icon: Megaphone, group: "Grow", description: "Lead funnel and live lead scoring" },
  { path: "/forecast", label: "Forecast & what-if", icon: LineChart, group: "Grow", description: "Revenue forecast and delivery simulator" },
  { path: "/metrics", label: "Metrics catalog", icon: Ruler, group: "Govern", description: "Metric definitions and generated SQL" },
  { path: "/quality", label: "Data quality", icon: BadgeCheck, group: "Govern", description: "dbt tests, model catalog and lineage" },
  { path: "/about", label: "About & API", icon: BookOpen, group: "Govern", description: "How it is built, and the API" },
];
