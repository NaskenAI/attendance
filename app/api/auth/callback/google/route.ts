import type { NextRequest } from "next/server";
import { getAuth } from "@/lib/sign-in";

/** Google sends people back here with a one-time code. It is the only address of the sign-in library that is open. */
export const GET = (request: NextRequest) => getAuth().handler(request);
