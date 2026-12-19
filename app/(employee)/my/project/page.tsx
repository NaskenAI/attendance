import type { Metadata } from "next";
import { MyProjectHome } from "./home";

export const metadata: Metadata = { title: "My project" };

/** An employee's project: next meeting, report, register, files, Knowledge and team reports. Linked from Home. */
export default async function MyProjectPage({ searchParams }: PageProps<"/my/project">) {
  return <MyProjectHome github={(await searchParams).github} />;
}
