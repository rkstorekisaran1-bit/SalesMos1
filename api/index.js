import { handleApiRequest } from "../server/apiMiddleware.js";

export default async function handler(req, res) {
  const reqUrl = new URL(req.url || "/", "http://localhost");
  const routeParam = reqUrl.searchParams.get("route");

  if (routeParam !== null) {
    reqUrl.searchParams.delete("route");
    const cleanRoute = routeParam.replace(/^\/+/, "");
    const qs = reqUrl.searchParams.toString();
    req.url = `/api/${cleanRoute}${qs ? `?${qs}` : ""}`;
  }

  return handleApiRequest(req, res, process.env);
}
