import { llms } from "@/site/seo";
export const GET = (req: Request) => llms(req, false);
