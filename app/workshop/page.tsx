import { notFound } from "next/navigation";
import ComponentWorkshop from "../components/component-workshop";

export default function Page() {
  if (!import.meta.env.DEV) notFound();
  return <ComponentWorkshop />;
}
