import { redirect } from "next/navigation";

/** Until sign-in exists (step 2), the app opens straight on the deck. */
export default function Home() {
  redirect("/deck");
}
