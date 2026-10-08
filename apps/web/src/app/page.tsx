import type { IGetAppUserResponse } from "@contractflow/contracts-schema";
import { api } from "./lib/api";

export const dynamic = "force-dynamic";

export default async function Home() {
  // let users: IGetAppUserResponse[] = [];
  // let error: string | null = null;

  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold">contractflow</h1>
    </main>
  );
}
