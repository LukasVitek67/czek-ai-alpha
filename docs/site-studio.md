# Web z jednoho zadání / One-brief Site Studio

Open **Settings → Website from one brief**. Describe the site in Czech or English. In either mode you get a three-section draft, a navigable preview and standalone HTML you can save yourself as `index.html`. The output follows the current app language. Changing the brief clears the old output; nothing is published automatically.

Try: `Vytvoř portfolio „Sever“; Projekty: Plakát pro kroužek; O mně: Studuji grafiku v Liberci; Spolupráce: Zajímá mě kulturní plakát.`

**Generate from template** is instant and offline. It selects a landing page, portfolio, blog or documentation and marks placeholders. Unmatched notes stay in the app preview, not in the copied HTML, unless you explicitly tick **Include brief notes**. The checkbox resets for each draft. Titles and recognized section content are still part of the site.

**Write copy with local AI** is optional. On a computer with a supported local Qwen 4 35B-A3B server, expand the panel, choose Strata, Ollama or llama.cpp, and click **Check catalog**. This sends no brief. Once the catalog offers an exact supported model ID, click **Generate with AI**. The app rechecks that exact ID and sends the current brief only to the preset loopback address, with no chat history, tools or cloud fallback. Your runtime itself might forward requests: verify its configuration before entering private information. The studio does not download, install or start models.

The AI chooses one of four layouts and proposes a title, introduction and three passages. The app accepts only a complete, bounded JSON result; it renders all model text as text, not executable markup. Drafts are marked unverified, and the original brief is not automatically appended to the AI draft. Check generated claims before use. A failed generation leaves any previously generated draft for the same brief intact. Editing or leaving during a request discards late results; leaving, closing the panel or switching runtime requires a fresh catalog check.

**Framework scope:** output is independent HTML, not a Jekyll, Hugo, Build Awesome, Gatsby, VuePress, Next.js, Pelican or Lovable project. The patterns used here are separated content/layout, collections, documentation navigation and preview. There is no dependency installation, remote backend, build or deployment.
