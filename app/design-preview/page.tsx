import { notFound } from "next/navigation";
import Dashboard from "../components/dashboard";
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Dashboard />;
}
