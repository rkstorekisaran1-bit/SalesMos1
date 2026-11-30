import { handleApiRequest } from "../server/apiMiddleware.js";

export default async function handler(req, res) {
  return handleApiRequest(req, res, process.env);
}
