import type { Metadata } from "next";
import { MyProjectHome } from "../home";

export const metadata: Metadata = { title: "Overview" };

/** An employee's project: what's next, what waits on them, the team's reports, files and Knowledge. */
export default function MyProjectPage() {
  return <MyProjectHome />;
}
