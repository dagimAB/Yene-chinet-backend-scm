import { Router } from "express";
import type { Request, Response } from "express";
import openApiDocument from "../docs/openapi";

const router = Router();

/**
 * Render complete standalone Scalar API Reference HTML page.
 */
function renderScalarHtml(pageTitle: string, openApiSpecUrl: string): string {
  const sanitizedTitle = pageTitle
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  const configJson = JSON.stringify({
    _integration: "express",
    theme: "purple",
    darkMode: true,
    layout: "modern",
    showSidebar: true,
    spec: {
      url: openApiSpecUrl,
      content: openApiDocument,
    },
    metaData: {
      title: sanitizedTitle,
      description: "Yene-Chinet Freight & Logistics Platform API Reference",
    },
  });

  return `<!doctype html>
<html lang="en">
  <head>
    <title>${sanitizedTitle}</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🚚</text></svg>" />
    <style>
      body {
        margin: 0;
        padding: 0;
        min-height: 100vh;
        background-color: #0f172a;
      }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
    <script type="text/javascript">
      Scalar.createApiReference('#app', ${configJson});
    </script>
  </body>
</html>`;
}

/**
 * @route   GET /docs/openapi.json
 * @desc    Serve the complete OpenAPI 3.1.0 specification in JSON format
 * @access  Public
 */
router.get("/openapi.json", (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).json(openApiDocument);
});

/**
 * @route   GET /docs
 * @desc    Interactive Scalar API Documentation
 * @access  Public
 */
router.get("/", (req: Request, res: Response) => {
  const baseUrl = req.baseUrl || "/docs";
  const openApiUrl = `${baseUrl}/openapi.json`;
  const html = renderScalarHtml(
    "Yene-Chinet Freight & Logistics API Documentation",
    openApiUrl,
  );
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
});

export default router;
